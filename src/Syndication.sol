// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

import {HederaTokenService} from "@hiero/token-service/HederaTokenService.sol";
import {IHederaTokenService} from "@hiero/token-service/IHederaTokenService.sol";
import {KeyHelper} from "@hiero/token-service/KeyHelper.sol";
import {ExpiryHelper} from "@hiero/token-service/ExpiryHelper.sol";
import {HederaResponseCodes} from "@hiero/common/HederaResponseCodes.sol";

/// @title  UCOMMERCE — threshold syndication of used cooking oil lots
/// @notice A broker offers a UCO lot, priced at an assessment the broker did
///         not sign, in units small enough for an agent to buy. When the
///         subscriptions reach the threshold the trade clears in the very
///         transaction that completes it; if the deadline passes first, anyone
///         can refund anyone.
///
/// Three properties are load-bearing, and each is enforced here rather than
/// promised in a README:
///
///   1. THE BROKER CANNOT SET THE PRICE. `openOffer` takes an EIP-712
///      assessment signed by `assessor` and uses *that* price. A broker who
///      wants a different number has to get the assessor to sign it.
///   2. THE BROKER IS NOT A LIVENESS DEPENDENCY. `execute` and `refund` are
///      permissionless. If every one of our agents dies mid-round, a filled
///      round can still be cleared and a missed round can still be refunded,
///      by anyone, indefinitely.
///   3. THE OWNER CANNOT TOUCH POOLED FUNDS. No owner-callable path moves
///      `settlement` or UCO. The owner may set roles and the fee, and the fee
///      is snapshotted into each offer at open, so it can never be retuned
///      against a round already underway.
///
/// Accounting is split three ways — `totalEscrow`, `settlementPot`,
/// `feesAccrued` — because one undifferentiated balance lets a claim mapping
/// exceed the tokens backing it. `backing()` exposes the identity; the tests
/// assert it after every state transition.
///
/// HTS usage is deliberately split: the `0x167` precompile for associate,
/// create, mint and burn — the operations that need Hedera-native authority —
/// and the ERC-20 facade for transfers, which is both simpler and the same
/// path SaucerSwap takes.
contract Syndication is Ownable2Step, EIP712, HederaTokenService, KeyHelper, ExpiryHelper {
    using SafeERC20 for IERC20;

    // ─────────────────────────────────────────────────────────── constants ──

    /// 1 UCO token = 1 kg, to milli-kg precision.
    uint8 public constant UCO_DECIMALS = 3;
    uint256 private constant UCO_SCALE = 1000; // 10 ** UCO_DECIMALS
    uint256 private constant KG_PER_TONNE = 1000;

    /// A hard ceiling the owner cannot exceed, so "the fee is small" is a
    /// property of the bytecode and not of our good intentions.
    uint16 public constant MAX_FEE_BPS = 500; // 5%

    /// An assessment older than this cannot open an offer. The real market
    /// assesses daily; an hour keeps the demo honest without being fragile.
    uint64 public constant MAX_ASSESSMENT_AGE = 1 hours;

    bytes32 private constant ASSESSMENT_TYPEHASH =
        keccak256("Assessment(uint64 pricePerTonne,uint64 observedAt,bytes32 sourceHash)");

    // ───────────────────────────────────────────────────────────── storage ──

    IERC20 public immutable settlement;
    uint8 public immutable settlementDecimals;

    /// The HTS unit token, created once in `initialize`. It is minted with a
    /// SUPPLY key and nothing else — no admin key, so it can never be mutated;
    /// no freeze, wipe, pause or KYC key, so no holder can ever be censored,
    /// including by us.
    address public uco;

    address public assessor;
    address public broker;
    uint16 public feeBps;

    uint256 public totalEscrow; // settlement held against OPEN offers
    uint256 public settlementPot; // settlement claimable by unit holders
    uint256 public feesAccrued; // the broker's unwithdrawn fees
    uint256 public outstandingKg; // UCO minted and not yet settled

    enum State {
        NONE,
        OPEN,
        EXECUTED,
        MISSED
    }

    struct Offer {
        address supplier; // receives settlement on fill
        uint64 pricePerTonne; // SNAPSHOT, settlement units per tonne
        uint32 tonnes;
        uint32 unitKg;
        uint16 unitsTotal;
        uint16 unitsSold;
        uint16 feeBps; // SNAPSHOT
        uint64 deadline;
        State state;
        bytes32 assessmentRef; // the EIP-712 digest the price came from
    }

    Offer[] private _offers;

    /// offerId => buyer => units held (cleared on claim or refund)
    mapping(uint256 => mapping(address => uint16)) public unitsOf;
    /// offerId => settlement escrowed for that offer
    mapping(uint256 => uint256) public escrowOf;

    // ────────────────────────────────────────────────────────────── events ──

    event Initialized(address uco, address settlement, uint8 settlementDecimals);
    event AssessorSet(address indexed assessor);
    event BrokerSet(address indexed broker);
    event FeeSet(uint16 feeBps);
    event OfferOpened(
        uint256 indexed offerId,
        address indexed supplier,
        uint64 pricePerTonne,
        uint32 tonnes,
        uint32 unitKg,
        uint16 unitsTotal,
        uint16 feeBps,
        uint64 deadline,
        bytes32 assessmentRef
    );
    event Subscribed(uint256 indexed offerId, address indexed buyer, uint16 units, uint256 paid);
    event Executed(uint256 indexed offerId, uint256 toSupplier, uint256 fee, uint256 kgMinted);
    event ExecutionDeferred(uint256 indexed offerId);
    event Missed(uint256 indexed offerId);
    event Refunded(uint256 indexed offerId, address indexed buyer, uint256 amount);
    event UnitsClaimed(uint256 indexed offerId, address indexed holder, uint256 kg);
    event SettlementFunded(address indexed from, uint256 amount);
    event Settled(address indexed holder, uint256 kg, uint256 amount);
    event FeesWithdrawn(address indexed to, uint256 amount);

    // ────────────────────────────────────────────────────────────── errors ──

    error AlreadyInitialized();
    error NotInitialized();
    error NotBroker();
    error BadAddress();
    error BadFee();
    error BadTerms();
    error BadDecimals();
    error StaleAssessment();
    error BadAssessmentSignature();
    error OfferNotOpen();
    error OfferFull();
    error PastDeadline();
    error DeadlineNotReached();
    error NothingToRefund();
    error NothingToClaim();
    error NotFilled();
    error EmptyPot();
    error HtsFailed(int64 code);
    error UnexpectedTransferAmount(uint256 expected, uint256 received);
    error HbarRefundFailed();

    // ───────────────────────────────────────────────────────── construction ──

    /// @param owner_ contract owner; MUST NOT be the hot deployer EOA
    /// @param settlement_ the settlement token (Hedera testnet: 0.0.5449)
    constructor(
        address owner_,
        address settlement_,
        address assessor_,
        address broker_,
        uint16 feeBps_
    ) Ownable(owner_) EIP712("UCOMMERCE", "1") {
        if (owner_ == address(0) || settlement_ == address(0)) revert BadAddress();
        _requireSignable(assessor_);
        _requireSignable(broker_);
        if (feeBps_ > MAX_FEE_BPS) revert BadFee();

        settlement = IERC20(settlement_);
        uint8 d = IERC20Metadata(settlement_).decimals();
        if (d == 0 || d > 18) revert BadDecimals();
        settlementDecimals = d;

        assessor = assessor_;
        broker = broker_;
        feeBps = feeBps_;

        emit AssessorSet(assessor_);
        emit BrokerSet(broker_);
        emit FeeSet(feeBps_);
    }

    /// @notice One-shot setup, separate from the constructor for two reasons:
    ///         creating an HTS token requires an explicit HBAR `value` payment
    ///         (~15 ℏ), and the contract must associate itself with the
    ///         settlement token before it can receive a single unit of it —
    ///         contracts get no automatic association slots.
    function initialize() external payable onlyOwner {
        if (uco != address(0)) revert AlreadyInitialized();

        int64 ar = associateToken(address(this), address(settlement));
        if (
            ar != HederaResponseCodes.SUCCESS
                && ar != HederaResponseCodes.TOKEN_ALREADY_ASSOCIATED_TO_ACCOUNT
        ) revert HtsFailed(ar);

        IHederaTokenService.HederaToken memory t;
        t.name = "UCOMMERCE UCO CIF ARA";
        t.symbol = "UCOARA";
        t.treasury = address(this);
        t.memo = "1 token = 1 kg UCO, CIF ARA basis, cash-settled";
        t.tokenSupplyType = false; // INFINITE: minted per filled round
        t.freezeDefault = false;

        IHederaTokenService.TokenKey[] memory keys = new IHederaTokenService.TokenKey[](1);
        keys[0] = getSingleKey(KeyType.SUPPLY, KeyValueType.CONTRACT_ID, address(this));
        t.tokenKeys = keys;
        t.expiry = createAutoRenewExpiry(address(this), 7776000); // 90 days

        // No `{value:}` modifier: createFungibleToken is an internal helper
        // that already forwards this call's msg.value on to 0x167. Setting
        // call options on it does not compile, and is unnecessary anyway —
        // but `initialize` must still be payable, because token creation needs
        // ~15 ℏ of actual HBAR rather than gas.
        (int64 rc, address created) = createFungibleToken(t, 0, int32(uint32(UCO_DECIMALS)));
        if (rc != HederaResponseCodes.SUCCESS) revert HtsFailed(rc);

        uco = created;
        emit Initialized(created, address(settlement), settlementDecimals);

        // MEASURED on Hedera testnet 2026-12-06: creating this token cost
        // ~24.5 HBAR, and the precompile keeps only what it needs — the
        // remainder stays in the contract. With no payable function other than
        // this one and no receive(), that remainder would be stranded forever:
        // the same "no withdraw path" defect this whole design is built
        // against, in miniature. Hand it straight back.
        //
        // This moves HBAR, never settlement or UCO, so it does not weaken
        // "the owner cannot touch pooled funds" — and it is one-shot, because
        // initialize can only ever run once.
        uint256 left = address(this).balance;
        if (left > 0) {
            (bool ok,) = payable(msg.sender).call{value: left}("");
            if (!ok) revert HbarRefundFailed();
        }
    }

    // ────────────────────────────────────────── owner powers: never funds ──

    function setAssessor(address a) external onlyOwner {
        _requireSignable(a);
        assessor = a;
        emit AssessorSet(a);
    }

    function setBroker(address b) external onlyOwner {
        _requireSignable(b);
        broker = b;
        emit BrokerSet(b);
    }

    /// @notice Affects only offers opened after this call, because every offer
    ///         snapshots `feeBps` at open.
    function setFee(uint16 f) external onlyOwner {
        if (f > MAX_FEE_BPS) revert BadFee();
        feeBps = f;
        emit FeeSet(f);
    }

    /// @notice Disabled. Dropping ownership to the zero address would freeze
    ///         the role setters forever with no way to rotate a leaked agent key.
    function renounceOwnership() public pure override {
        revert("renounce disabled");
    }

    // ────────────────────────────────────────────────────────── the market ──

    struct Assessment {
        uint64 pricePerTonne; // settlement units per tonne
        uint64 observedAt; // unix seconds
        bytes32 sourceHash; // hash of the published source material
    }

    /// @notice Open a round. The price comes from `a`, never from the caller:
    ///         the broker chooses *whether* and *what size* to syndicate, not
    ///         at what price.
    function openOffer(
        address supplier,
        uint32 tonnes,
        uint32 unitKg,
        uint16 unitsTotal,
        uint64 deadline,
        Assessment calldata a,
        bytes calldata assessorSig
    ) external returns (uint256 offerId) {
        if (uco == address(0)) revert NotInitialized();
        if (msg.sender != broker) revert NotBroker();
        _requireSignable(supplier);

        if (tonnes == 0 || unitKg == 0 || unitsTotal == 0) revert BadTerms();
        // The lot must be exactly the units it is sold in: no remainder, no dust.
        if (uint256(unitsTotal) * unitKg != uint256(tonnes) * KG_PER_TONNE) revert BadTerms();
        if (deadline <= block.timestamp) revert PastDeadline();

        bytes32 ref = _verifyAssessment(a, assessorSig);
        // Reject terms whose unit price would lose value to flooring.
        if ((uint256(a.pricePerTonne) * unitKg) % KG_PER_TONNE != 0) revert BadTerms();

        _offers.push(
            Offer({
                supplier: supplier,
                pricePerTonne: a.pricePerTonne,
                tonnes: tonnes,
                unitKg: unitKg,
                unitsTotal: unitsTotal,
                unitsSold: 0,
                feeBps: feeBps,
                deadline: deadline,
                state: State.OPEN,
                assessmentRef: ref
            })
        );
        offerId = _offers.length - 1;

        emit OfferOpened(
            offerId, supplier, a.pricePerTonne, tonnes, unitKg, unitsTotal, feeBps, deadline, ref
        );
    }

    /// @notice Buy `units` of an open round. If this purchase fills it, the
    ///         trade clears in this same transaction. There are no timers on a
    ///         blockchain, so the buyer who completes the threshold is the one
    ///         with both the reason and the opportunity to trigger it.
    function subscribe(uint256 offerId, uint16 units) external {
        Offer storage o = _offers[offerId];
        if (o.state != State.OPEN) revert OfferNotOpen();
        if (block.timestamp > o.deadline) revert PastDeadline();
        // Widened deliberately: uint16 + uint16 can wrap into a panic, which
        // would surface as an arithmetic error instead of OfferFull().
        if (units == 0 || uint256(o.unitsSold) + units > o.unitsTotal) revert OfferFull();

        uint256 cost = unitPrice(offerId) * units;

        o.unitsSold += units;
        unitsOf[offerId][msg.sender] += units;
        escrowOf[offerId] += cost;
        totalEscrow += cost;

        _pullExact(cost);
        emit Subscribed(offerId, msg.sender, units, cost);

        if (o.unitsSold == o.unitsTotal) {
            // Wrapped deliberately: an HTS mint failure must not revert
            // someone's purchase. If it fails, the round is filled and
            // executable and ANYONE can retry `execute` — which is also why
            // `execute` is a live path rather than dead code.
            try this.execute(offerId) {}
            catch {
                emit ExecutionDeferred(offerId);
            }
        }
    }

    /// @notice Clear a filled round. Permissionless, and callable after the
    ///         deadline too: a round that filled in time stays executable.
    function execute(uint256 offerId) external {
        Offer storage o = _offers[offerId];
        if (o.state != State.OPEN) revert OfferNotOpen();
        if (o.unitsSold != o.unitsTotal) revert NotFilled();

        uint256 total = escrowOf[offerId];
        uint256 fee = (total * o.feeBps) / 10_000;
        uint256 toSupplier = total - fee;
        uint256 kg = uint256(o.tonnes) * KG_PER_TONNE;

        // Effects before interactions.
        o.state = State.EXECUTED;
        escrowOf[offerId] = 0;
        totalEscrow -= total;
        feesAccrued += fee;
        outstandingKg += kg;

        settlement.safeTransfer(o.supplier, toSupplier);

        (int64 rc,,) = mintToken(uco, _toInt64(kg * UCO_SCALE), new bytes[](0));
        if (rc != HederaResponseCodes.SUCCESS) revert HtsFailed(rc);

        emit Executed(offerId, toSupplier, fee, kg);
    }

    /// @notice Take delivery of units bought in a cleared round. Pull, not
    ///         push: one holder at a time, so no single failing transfer can
    ///         block everybody else.
    function claimUnits(uint256 offerId) external {
        Offer storage o = _offers[offerId];
        if (o.state != State.EXECUTED) revert OfferNotOpen();

        uint16 u = unitsOf[offerId][msg.sender];
        if (u == 0) revert NothingToClaim();
        unitsOf[offerId][msg.sender] = 0;

        uint256 kg = uint256(u) * o.unitKg;
        IERC20(uco).safeTransfer(msg.sender, kg * UCO_SCALE);

        emit UnitsClaimed(offerId, msg.sender, kg);
    }

    /// @notice Refund a subscriber of a round that missed its threshold.
    ///         ANYONE may call this, for ANYONE. The pool holds other people's
    ///         money and must never depend on us being alive to give it back.
    ///         No fee is charged on a missed round.
    function refund(uint256 offerId, address buyer) external {
        Offer storage o = _offers[offerId];
        if (o.state == State.NONE) revert OfferNotOpen();
        if (block.timestamp <= o.deadline) revert DeadlineNotReached();

        if (o.state == State.OPEN) {
            if (o.unitsSold == o.unitsTotal) revert NotFilled(); // filled: execute it instead
            o.state = State.MISSED;
            emit Missed(offerId);
        }
        if (o.state != State.MISSED) revert OfferNotOpen();

        uint16 u = unitsOf[offerId][buyer];
        if (u == 0) revert NothingToRefund();
        unitsOf[offerId][buyer] = 0;

        uint256 amount = unitPrice(offerId) * u;
        escrowOf[offerId] -= amount;
        totalEscrow -= amount;

        settlement.safeTransfer(buyer, amount);
        emit Refunded(offerId, buyer, amount);
    }

    // ────────────────────────────────────────────────────────── settlement ──

    /// @notice Add settlement funds claimable by unit holders. Permissionless:
    ///         whoever buys the lot onward pays in here.
    function fundSettlement(uint256 amount) external {
        if (amount == 0) revert BadTerms();
        settlementPot += amount;
        _pullExact(amount);
        emit SettlementFunded(msg.sender, amount);
    }

    /// @notice Burn `kg` of UCO and pull the pro-rata share of the pot. The
    ///         holder must first approve this contract for `kg * 1000` UCO.
    ///         An empty pot is not an error state — it is the roll: holders
    ///         keep their units into the next window.
    function claimSettlement(uint256 kg) external {
        if (kg == 0 || kg > outstandingKg) revert BadTerms();
        if (settlementPot == 0) revert EmptyPot();

        uint256 amount = (settlementPot * kg) / outstandingKg;

        settlementPot -= amount;
        outstandingKg -= kg;

        uint256 amt = kg * UCO_SCALE;
        IERC20(uco).safeTransferFrom(msg.sender, address(this), amt);
        (int64 br,) = burnToken(uco, _toInt64(amt), new int64[](0));
        if (br != HederaResponseCodes.SUCCESS) revert HtsFailed(br);

        settlement.safeTransfer(msg.sender, amount);
        emit Settled(msg.sender, kg, amount);
    }

    /// @notice The broker withdraws the fees it earned. Not an owner power.
    function withdrawFees(address to) external {
        if (msg.sender != broker) revert NotBroker();
        _requireSignable(to);
        uint256 amount = feesAccrued;
        if (amount == 0) revert NothingToClaim();
        feesAccrued = 0;
        settlement.safeTransfer(to, amount);
        emit FeesWithdrawn(to, amount);
    }

    // ─────────────────────────────────────────────────────────────── views ──

    function offerCount() external view returns (uint256) {
        return _offers.length;
    }

    function offer(uint256 offerId) external view returns (Offer memory) {
        return _offers[offerId];
    }

    /// Settlement units per unit of the lot, derived from the signed assessment.
    function unitPrice(uint256 offerId) public view returns (uint256) {
        Offer storage o = _offers[offerId];
        return (uint256(o.pricePerTonne) * o.unitKg) / KG_PER_TONNE;
    }

    /// The accounting identity the contract must always satisfy.
    function backing() external view returns (uint256 held, uint256 owed) {
        held = settlement.balanceOf(address(this));
        owed = totalEscrow + settlementPot + feesAccrued;
    }

    function assessmentDigest(Assessment calldata a) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(abi.encode(ASSESSMENT_TYPEHASH, a.pricePerTonne, a.observedAt, a.sourceHash))
        );
    }

    // ──────────────────────────────────────────────────────────── internal ──

    function _verifyAssessment(Assessment calldata a, bytes calldata sig)
        internal
        view
        returns (bytes32 ref)
    {
        if (a.pricePerTonne == 0) revert BadTerms();
        if (a.observedAt > block.timestamp) revert StaleAssessment();
        if (block.timestamp - a.observedAt > MAX_ASSESSMENT_AGE) revert StaleAssessment();

        ref = assessmentDigest(a);
        if (ECDSA.recover(ref, sig) != assessor) revert BadAssessmentSignature();
    }

    /// Long-zero Hedera addresses — and therefore ED25519, key-list and
    /// threshold accounts — have twelve leading zero bytes and can never
    /// satisfy `ecrecover`. Reject them at registration, not at use.
    function _requireSignable(address who) internal pure {
        if (who == address(0) || bytes12(bytes20(who)) == 0) revert BadAddress();
    }

    /// Pull exactly `amount` of settlement, or revert.
    ///
    /// HTS tokens can carry *fractional custom fees*, so a token can deliver
    /// less than it was asked to move. `safeTransferFrom` would not notice:
    /// the escrow would record the full amount while the pool received less,
    /// and the shortfall would surface as the last refund failing — i.e. as
    /// someone else's money going missing. Measure the delta and refuse.
    function _pullExact(uint256 amount) internal {
        uint256 before = settlement.balanceOf(address(this));
        settlement.safeTransferFrom(msg.sender, address(this), amount);
        uint256 received = settlement.balanceOf(address(this)) - before;
        if (received != amount) revert UnexpectedTransferAmount(amount, received);
    }

    /// Every HTS amount is `int64`. A silent truncation here would mint or
    /// burn the wrong quantity, so it reverts instead. This is the single
    /// place in the contract allowed to narrow to int64.
    ///
    /// Note for readers of the lint output: the casts below are the checked
    /// ones — the bound is asserted on the preceding line, which is the whole
    /// point of routing every HTS amount through here.
    // forge-lint: disable-next-line(unsafe-typecast)
    function _toInt64(uint256 v) internal pure returns (int64) {
        if (v > uint256(uint64(type(int64).max))) revert BadTerms();
        // forge-lint: disable-next-line(unsafe-typecast)
        return int64(uint64(v));
    }
}
