// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, console2} from "forge-std/Test.sol";
import {Syndication} from "../src/Syndication.sol";
import {MockHts, MockHtsToken} from "./mocks/MockHts.sol";
import {MockSettlement, FeeOnTransferSettlement} from "./mocks/MockSettlement.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable2Step.sol";

/// The prior project's 22 adversarial tests missed every one of its 46 defects
/// because each test used one restaurant, one collector, one lot and one
/// friendly token mock. This suite is written against that lesson: many
/// buyers, several rounds, a stranger doing the refunding, and hostile tokens.
contract SyndicationTest is Test {
    address constant HTS = address(0x167);

    Syndication syn;
    MockSettlement usdc;
    MockHts hts;

    uint256 assessorPk = 0xA55E55;
    address assessor;
    address owner;
    address broker;
    address supplier;
    address stranger;

    // One tonne, 100 units of 10 kg, at $1,200/t with 6-decimal settlement.
    uint64 constant PRICE_PER_TONNE = 1_200_000_000; // $1,200.000000
    uint32 constant TONNES = 1;
    uint32 constant UNIT_KG = 10;
    uint16 constant UNITS_TOTAL = 100;
    uint256 constant UNIT_PRICE = 12_000_000; // $12.000000
    uint256 constant ROUND_TOTAL = 1_200_000_000; // $1,200
    uint16 constant FEE_BPS = 100; // 1%

    address[] buyers;

    function setUp() public {
        vm.warp(1_765_000_000);
        assessor = vm.addr(assessorPk);
        owner = makeAddr("owner");
        broker = makeAddr("broker");
        supplier = makeAddr("supplier");
        stranger = makeAddr("stranger");

        // Stand the HTS system contract up at its real address.
        MockHts impl = new MockHts();
        vm.etch(HTS, address(impl).code);
        hts = MockHts(HTS);

        usdc = new MockSettlement(6);
        syn = new Syndication(owner, address(usdc), assessor, broker, FEE_BPS);

        vm.deal(owner, 100 ether);
        vm.prank(owner);
        syn.initialize{value: 50 ether}();

        for (uint256 i = 0; i < 10; i++) {
            address b = makeAddr(string.concat("buyer", vm.toString(i)));
            buyers.push(b);
            usdc.mint(b, 1_000_000_000);
            vm.prank(b);
            usdc.approve(address(syn), type(uint256).max);
        }
    }

    // ───────────────────────────────────────────────────────────── helpers ──

    function _assessment(uint64 price, uint64 observedAt)
        internal
        view
        returns (Syndication.Assessment memory a, bytes memory sig)
    {
        a = Syndication.Assessment({
            pricePerTonne: price,
            observedAt: observedAt,
            sourceHash: keccak256("argus uco fob ara 2026-12-05")
        });
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(assessorPk, syn.assessmentDigest(a));
        sig = abi.encodePacked(r, s, v);
    }

    function _openDefaultOffer() internal returns (uint256 id) {
        (Syndication.Assessment memory a, bytes memory sig) =
            _assessment(PRICE_PER_TONNE, uint64(block.timestamp));
        vm.prank(broker);
        id = syn.openOffer(
            supplier, TONNES, UNIT_KG, UNITS_TOTAL, uint64(block.timestamp + 1 days), a, sig
        );
    }

    /// The accounting identity. Asserted after every state transition, because
    /// the prior audit's single most repeated finding was a pool whose claims
    /// could exceed the tokens backing them.
    function _assertBacked() internal view {
        (uint256 held, uint256 owed) = syn.backing();
        assertEq(held, owed, "backing identity broken");
    }

    function _fillRound(uint256 id) internal {
        for (uint256 i = 0; i < 10; i++) {
            vm.prank(buyers[i]);
            syn.subscribe(id, 10);
            _assertBacked();
        }
    }

    // ───────────────────────────────────────────────── the happy path ──

    function test_fullRoundFillsAndClearsInline() public {
        uint256 id = _openDefaultOffer();
        assertEq(syn.unitPrice(id), UNIT_PRICE);

        _fillRound(id);

        // The tenth buyer's purchase cleared the trade in its own transaction.
        assertEq(uint8(syn.offer(id).state), uint8(Syndication.State.EXECUTED));

        uint256 fee = (ROUND_TOTAL * FEE_BPS) / 10_000;
        assertEq(fee, 12_000_000, "fee should be $12 on a $1,200 round");
        assertEq(usdc.balanceOf(supplier), ROUND_TOTAL - fee);
        assertEq(syn.feesAccrued(), fee);
        assertEq(syn.totalEscrow(), 0);
        assertEq(syn.outstandingKg(), 1000);
        _assertBacked();

        // 1 tonne minted as 1,000 kg at 3 decimals, held by the contract until claimed.
        MockHtsToken uco = MockHtsToken(syn.uco());
        assertEq(uco.totalSupply(), 1000 * 1000);
        assertEq(uco.balanceOf(address(syn)), 1000 * 1000);
    }

    function test_claimUnitsPullsTokens() public {
        uint256 id = _openDefaultOffer();
        _fillRound(id);

        MockHtsToken uco = MockHtsToken(syn.uco());
        vm.prank(buyers[0]);
        syn.claimUnits(id);

        // 10 units x 10 kg = 100 kg = 100.000 tokens
        assertEq(uco.balanceOf(buyers[0]), 100 * 1000);
        assertEq(syn.unitsOf(id, buyers[0]), 0);

        vm.prank(buyers[0]);
        vm.expectRevert(Syndication.NothingToClaim.selector);
        syn.claimUnits(id);
    }

    function test_brokerWithdrawsItsOwnFees() public {
        uint256 id = _openDefaultOffer();
        _fillRound(id);

        vm.prank(broker);
        syn.withdrawFees(broker);
        assertEq(usdc.balanceOf(broker), 12_000_000);
        assertEq(syn.feesAccrued(), 0);
        _assertBacked();
    }

    // ────────────────────────────────── the exit, designed before the entry ──

    function test_missedRound_strangerRefundsEveryone() public {
        uint256 id = _openDefaultOffer();

        // Half-subscribed: the threshold never clears.
        for (uint256 i = 0; i < 5; i++) {
            vm.prank(buyers[i]);
            syn.subscribe(id, 10);
        }
        _assertBacked();

        vm.warp(block.timestamp + 1 days + 1);

        // Nobody involved in the round, and nobody involved in the project,
        // calls this. It must still work.
        for (uint256 i = 0; i < 5; i++) {
            uint256 before = usdc.balanceOf(buyers[i]);
            vm.prank(stranger);
            syn.refund(id, buyers[i]);
            assertEq(usdc.balanceOf(buyers[i]) - before, 10 * UNIT_PRICE, "not made whole");
            _assertBacked();
        }

        assertEq(uint8(syn.offer(id).state), uint8(Syndication.State.MISSED));
        assertEq(syn.totalEscrow(), 0);
        assertEq(syn.escrowOf(id), 0);
    }

    function test_noFeeChargedOnMissedRound() public {
        uint256 id = _openDefaultOffer();
        vm.prank(buyers[0]);
        syn.subscribe(id, 10);

        vm.warp(block.timestamp + 1 days + 1);
        vm.prank(stranger);
        syn.refund(id, buyers[0]);

        assertEq(syn.feesAccrued(), 0, "a missed round must not earn the broker anything");
        assertEq(usdc.balanceOf(buyers[0]), 1_000_000_000, "refund must be the full amount");
    }

    function test_refundBeforeDeadlineReverts() public {
        uint256 id = _openDefaultOffer();
        vm.prank(buyers[0]);
        syn.subscribe(id, 10);

        vm.prank(stranger);
        vm.expectRevert(Syndication.DeadlineNotReached.selector);
        syn.refund(id, buyers[0]);
    }

    function test_filledRoundCannotBeRefunded() public {
        uint256 id = _openDefaultOffer();
        _fillRound(id);
        vm.warp(block.timestamp + 1 days + 1);

        vm.prank(stranger);
        vm.expectRevert(Syndication.OfferNotOpen.selector);
        syn.refund(id, buyers[0]);
    }

    function test_subscribeAfterDeadlineReverts() public {
        uint256 id = _openDefaultOffer();
        vm.warp(block.timestamp + 1 days + 1);
        vm.prank(buyers[0]);
        vm.expectRevert(Syndication.PastDeadline.selector);
        syn.subscribe(id, 1);
    }

    // ───────────────────────── the broker is not a liveness dependency ──

    function test_executeIsLiveWhenInlineMintFails() public {
        uint256 id = _openDefaultOffer();

        // Force the inline mint to fail on the filling subscription.
        hts.setFailMintTimes(1);

        for (uint256 i = 0; i < 10; i++) {
            vm.prank(buyers[i]);
            syn.subscribe(id, 10);
        }

        // The purchase succeeded; the clearing did not. The round is filled
        // and still OPEN, with every subscriber's money intact.
        assertEq(uint8(syn.offer(id).state), uint8(Syndication.State.OPEN));
        assertEq(syn.offer(id).unitsSold, UNITS_TOTAL);
        _assertBacked();

        // Note on the lever: the catch reverts the whole inner frame, which
        // includes the mock's own decrement of failMintTimes. So the flag is
        // still set here, and clearing it explicitly is what models the
        // transient HTS failure going away.
        hts.setFailMintTimes(0);

        // Anyone at all can now clear it. Not the broker. Not the owner.
        vm.prank(stranger);
        syn.execute(id);

        assertEq(uint8(syn.offer(id).state), uint8(Syndication.State.EXECUTED));
        assertEq(usdc.balanceOf(supplier), ROUND_TOTAL - 12_000_000);
        _assertBacked();
    }

    function test_executeRevertsOnUnfilledRound() public {
        uint256 id = _openDefaultOffer();
        vm.prank(buyers[0]);
        syn.subscribe(id, 10);

        vm.prank(stranger);
        vm.expectRevert(Syndication.NotFilled.selector);
        syn.execute(id);
    }

    // ──────────────────────────── the broker cannot set the price ──

    function test_brokerCannotPriceWithUnsignedAssessment() public {
        Syndication.Assessment memory a = Syndication.Assessment({
            pricePerTonne: 600_000_000, // half price, to its own benefit
            observedAt: uint64(block.timestamp),
            sourceHash: keccak256("invented")
        });
        // Signed by the broker, not the assessor.
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(0xB20B20, syn.assessmentDigest(a));

        vm.prank(broker);
        vm.expectRevert(Syndication.BadAssessmentSignature.selector);
        syn.openOffer(
            supplier,
            TONNES,
            UNIT_KG,
            UNITS_TOTAL,
            uint64(block.timestamp + 1 days),
            a,
            abi.encodePacked(r, s, v)
        );
    }

    function test_brokerCannotTamperWithSignedPrice() public {
        (Syndication.Assessment memory a, bytes memory sig) =
            _assessment(PRICE_PER_TONNE, uint64(block.timestamp));

        // Same signature, different price. The digest no longer matches.
        a.pricePerTonne = 2_400_000_000;

        vm.prank(broker);
        vm.expectRevert(Syndication.BadAssessmentSignature.selector);
        syn.openOffer(
            supplier, TONNES, UNIT_KG, UNITS_TOTAL, uint64(block.timestamp + 1 days), a, sig
        );
    }

    function test_staleAssessmentRejected() public {
        (Syndication.Assessment memory a, bytes memory sig) =
            _assessment(PRICE_PER_TONNE, uint64(block.timestamp));
        vm.warp(block.timestamp + 2 hours);

        vm.prank(broker);
        vm.expectRevert(Syndication.StaleAssessment.selector);
        syn.openOffer(
            supplier, TONNES, UNIT_KG, UNITS_TOTAL, uint64(block.timestamp + 1 days), a, sig
        );
    }

    function test_futureDatedAssessmentRejected() public {
        (Syndication.Assessment memory a, bytes memory sig) =
            _assessment(PRICE_PER_TONNE, uint64(block.timestamp + 1 hours));

        vm.prank(broker);
        vm.expectRevert(Syndication.StaleAssessment.selector);
        syn.openOffer(
            supplier, TONNES, UNIT_KG, UNITS_TOTAL, uint64(block.timestamp + 1 days), a, sig
        );
    }

    function test_onlyBrokerCanOpenAnOffer() public {
        (Syndication.Assessment memory a, bytes memory sig) =
            _assessment(PRICE_PER_TONNE, uint64(block.timestamp));

        vm.prank(stranger);
        vm.expectRevert(Syndication.NotBroker.selector);
        syn.openOffer(
            supplier, TONNES, UNIT_KG, UNITS_TOTAL, uint64(block.timestamp + 1 days), a, sig
        );
    }

    // ─────────────────────── the owner cannot touch pooled funds ──

    function test_ownerHasNoPathToPooledFunds() public {
        uint256 id = _openDefaultOffer();
        for (uint256 i = 0; i < 5; i++) {
            vm.prank(buyers[i]);
            syn.subscribe(id, 10);
        }
        uint256 pooled = usdc.balanceOf(address(syn));
        assertGt(pooled, 0);

        // Exercise every owner-callable function. None may move a single unit.
        vm.startPrank(owner);
        syn.setFee(500);
        syn.setAssessor(assessor);
        syn.setBroker(broker);
        vm.expectRevert(Syndication.AlreadyInitialized.selector);
        syn.initialize();
        vm.stopPrank();

        assertEq(usdc.balanceOf(address(syn)), pooled, "owner moved pooled funds");

        // And the fee path is the broker's, not the owner's.
        vm.prank(owner);
        vm.expectRevert(Syndication.NotBroker.selector);
        syn.withdrawFees(owner);
        _assertBacked();
    }

    function test_ownerCannotRetuneFeeOnALiveRound() public {
        uint256 id = _openDefaultOffer(); // snapshotted at 1%

        vm.prank(owner);
        syn.setFee(500); // 5%, the ceiling

        _fillRound(id);

        // The round pays the fee it was opened with, not the current one.
        assertEq(syn.feesAccrued(), 12_000_000, "fee was retuned against a live round");
        assertEq(usdc.balanceOf(supplier), ROUND_TOTAL - 12_000_000);
    }

    function test_feeCeilingIsEnforced() public {
        vm.prank(owner);
        vm.expectRevert(Syndication.BadFee.selector);
        syn.setFee(501);
    }

    function test_renounceOwnershipDisabled() public {
        vm.prank(owner);
        vm.expectRevert(bytes("renounce disabled"));
        syn.renounceOwnership();
        assertEq(syn.owner(), owner);
    }

    function test_onlyOwnerCanSetRoles() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, stranger));
        syn.setBroker(stranger);
    }

    // ───────────────────────────────────────── hostile tokens and addresses ──

    function test_feeOnTransferSettlementIsRejected() public {
        FeeOnTransferSettlement hostile = new FeeOnTransferSettlement(6, 100); // 1% skim
        Syndication s2 = new Syndication(owner, address(hostile), assessor, broker, FEE_BPS);
        vm.deal(owner, 100 ether);
        vm.prank(owner);
        s2.initialize{value: 50 ether}();

        (Syndication.Assessment memory a, bytes memory sig) = (
            Syndication.Assessment({
                pricePerTonne: PRICE_PER_TONNE,
                observedAt: uint64(block.timestamp),
                sourceHash: keccak256("x")
            }),
            bytes("")
        );
        (uint8 v, bytes32 r, bytes32 ss) = vm.sign(assessorPk, s2.assessmentDigest(a));
        sig = abi.encodePacked(r, ss, v);

        vm.prank(broker);
        uint256 id = s2.openOffer(
            supplier, TONNES, UNIT_KG, UNITS_TOTAL, uint64(block.timestamp + 1 days), a, sig
        );

        hostile.mint(buyers[0], 1_000_000_000);
        vm.startPrank(buyers[0]);
        hostile.approve(address(s2), type(uint256).max);
        // The pool would have been short by 1% of every subscription. Refuse.
        vm.expectRevert(
            abi.encodeWithSelector(
                Syndication.UnexpectedTransferAmount.selector, 120_000_000, 118_800_000
            )
        );
        s2.subscribe(id, 10);
        vm.stopPrank();
    }

    function test_longZeroAddressRejectedAtRegistration() public {
        // 0.0.5449 as a long-zero address: twelve leading zero bytes, so it
        // could never satisfy ecrecover. This is also the shape of every
        // ED25519 and key-list account.
        address longZero = address(0x0000000000000000000000000000000000001549);
        vm.prank(owner);
        vm.expectRevert(Syndication.BadAddress.selector);
        syn.setAssessor(longZero);
    }

    function test_constructorRejectsZeroDecimalsToken() public {
        MockSettlement weird = new MockSettlement(0);
        vm.expectRevert(Syndication.BadDecimals.selector);
        new Syndication(owner, address(weird), assessor, broker, FEE_BPS);
    }

    // ─────────────────────────────────────────────────── terms and precision ──

    function test_lotMustEqualTheUnitsItIsSoldIn() public {
        (Syndication.Assessment memory a, bytes memory sig) =
            _assessment(PRICE_PER_TONNE, uint64(block.timestamp));

        vm.prank(broker);
        vm.expectRevert(Syndication.BadTerms.selector);
        // 99 units x 10 kg = 990 kg, not one tonne.
        syn.openOffer(supplier, 1, 10, 99, uint64(block.timestamp + 1 days), a, sig);
    }

    function test_termsThatWouldLoseValueToFlooringAreRejected() public {
        // $1,200.000001/t with a 1 kg unit floors to $1.200000, losing dust on
        // every single unit.
        (Syndication.Assessment memory a, bytes memory sig) =
            _assessment(1_200_000_001, uint64(block.timestamp));

        vm.prank(broker);
        vm.expectRevert(Syndication.BadTerms.selector);
        syn.openOffer(supplier, 1, 1, 1000, uint64(block.timestamp + 1 days), a, sig);
    }

    function test_cannotOversubscribe() public {
        uint256 id = _openDefaultOffer();
        for (uint256 i = 0; i < 10; i++) {
            vm.prank(buyers[i]);
            syn.subscribe(id, 10);
        }
        vm.prank(stranger);
        vm.expectRevert(Syndication.OfferNotOpen.selector);
        syn.subscribe(id, 1);
    }

    // ───────────────────────────────────────────────────── multiple rounds ──

    function test_twoRoundsKeepSeparateBooks() public {
        uint256 a1 = _openDefaultOffer();
        uint256 a2 = _openDefaultOffer();
        assertEq(syn.offerCount(), 2);

        // Fill the first, half-fill the second.
        _fillRound(a1);
        for (uint256 i = 0; i < 5; i++) {
            vm.prank(buyers[i]);
            syn.subscribe(a2, 10);
        }

        assertEq(uint8(syn.offer(a1).state), uint8(Syndication.State.EXECUTED));
        assertEq(uint8(syn.offer(a2).state), uint8(Syndication.State.OPEN));
        assertEq(syn.escrowOf(a1), 0);
        assertEq(syn.escrowOf(a2), 5 * 10 * UNIT_PRICE);
        assertEq(syn.totalEscrow(), 5 * 10 * UNIT_PRICE);
        _assertBacked();

        // The missed round refunds without touching the executed one.
        vm.warp(block.timestamp + 1 days + 1);
        for (uint256 i = 0; i < 5; i++) {
            vm.prank(stranger);
            syn.refund(a2, buyers[i]);
        }
        assertEq(syn.totalEscrow(), 0);
        assertEq(syn.feesAccrued(), 12_000_000, "only the filled round earned a fee");
        _assertBacked();
    }

    // ───────────────────────────────────────────────────────── settlement ──

    function test_emptyPotIsTheRollNotAnError() public {
        uint256 id = _openDefaultOffer();
        _fillRound(id);
        vm.prank(buyers[0]);
        syn.claimUnits(id);

        // Nobody has bought the lot onward, so there is nothing to settle.
        // Holders keep their units: that is the roll.
        vm.prank(buyers[0]);
        vm.expectRevert(Syndication.EmptyPot.selector);
        syn.claimSettlement(100);

        assertEq(MockHtsToken(syn.uco()).balanceOf(buyers[0]), 100 * 1000, "units still held");
    }

    function test_settlementIsProRataAndBurnsUnits() public {
        uint256 id = _openDefaultOffer();
        _fillRound(id);

        MockHtsToken uco = MockHtsToken(syn.uco());
        vm.prank(buyers[0]);
        syn.claimUnits(id); // 100 kg of the 1,000 kg round

        // An onward buyer pays $1,300 for the tonne.
        usdc.mint(stranger, 1_300_000_000);
        vm.startPrank(stranger);
        usdc.approve(address(syn), type(uint256).max);
        syn.fundSettlement(1_300_000_000);
        vm.stopPrank();
        _assertBacked();

        vm.startPrank(buyers[0]);
        uco.approve(address(syn), type(uint256).max);
        syn.claimSettlement(100); // 100 kg of 1,000 outstanding = 10%
        vm.stopPrank();

        assertEq(usdc.balanceOf(buyers[0]), 1_000_000_000 - 120_000_000 + 130_000_000);
        assertEq(uco.balanceOf(buyers[0]), 0, "units must be burned on settlement");
        assertEq(syn.outstandingKg(), 900);
        assertEq(syn.settlementPot(), 1_170_000_000);
        _assertBacked();
    }

    function test_cannotSettleMoreThanOutstanding() public {
        uint256 id = _openDefaultOffer();
        _fillRound(id);
        usdc.mint(stranger, 100_000_000);
        vm.startPrank(stranger);
        usdc.approve(address(syn), type(uint256).max);
        syn.fundSettlement(100_000_000);
        vm.expectRevert(Syndication.BadTerms.selector);
        syn.claimSettlement(1001);
        vm.stopPrank();
    }

    // ────────────────────────────────────────────────────────── initialize ──

    /// Token creation is paid in HBAR and the precompile keeps only what it
    /// needs. On real testnet that left 25.50 HBAR sitting in the contract with
    /// no function able to move it — stranded funds, which is the defect class
    /// this design exists to argue against. The excess must come back.
    function test_initializeStrandsNoHbarInTheContract() public {
        Syndication fresh = new Syndication(owner, address(usdc), assessor, broker, FEE_BPS);
        vm.deal(owner, 100 ether);

        // Simulate what the real network did: creation consumed ~24.5 HBAR and
        // left the remainder sitting in the contract, credited at the protocol
        // level rather than through an EVM call.
        uint256 leftover = 25.5 ether;
        vm.deal(address(fresh), leftover);

        // Read the fee BEFORE the prank: hts.CREATE_FEE() is an external call
        // and would consume it, so initialize would arrive from the test
        // contract instead of the owner.
        uint256 fee = hts.CREATE_FEE();
        uint256 before = owner.balance;

        vm.prank(owner);
        fresh.initialize{value: fee}();

        assertEq(address(fresh).balance, 0, "HBAR stranded in the contract");
        assertEq(owner.balance, before - fee + leftover, "the leftover was not handed back");
    }

    /// 20 HBAR really did revert on testnet with INSUFFICIENT_TX_FEE (9), and
    /// the contract surfaces the raw HTS code rather than a bare revert — which
    /// is the only reason that failure was diagnosable at all.
    function test_underpaidTokenCreationRevertsWithTheHtsCode() public {
        Syndication fresh = new Syndication(owner, address(usdc), assessor, broker, FEE_BPS);
        vm.deal(owner, 100 ether);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(Syndication.HtsFailed.selector, int64(9)));
        fresh.initialize{value: 20 ether}();
    }

    function test_initializeIsOneShotAndOwnerOnly() public {
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, stranger));
        syn.initialize();

        vm.prank(owner);
        vm.expectRevert(Syndication.AlreadyInitialized.selector);
        syn.initialize();
    }

    function test_cannotOpenAnOfferBeforeInitialize() public {
        Syndication fresh = new Syndication(owner, address(usdc), assessor, broker, FEE_BPS);
        (Syndication.Assessment memory a, bytes memory sig) =
            _assessment(PRICE_PER_TONNE, uint64(block.timestamp));
        // Signature was made against `syn`'s domain, so this would fail on the
        // signature too; assert the initialize guard fires first.
        vm.prank(broker);
        vm.expectRevert(Syndication.NotInitialized.selector);
        fresh.openOffer(
            supplier, TONNES, UNIT_KG, UNITS_TOTAL, uint64(block.timestamp + 1 days), a, sig
        );
    }
}
