// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IHederaTokenService} from "@hiero/token-service/IHederaTokenService.sol";

/// A minimal ERC-20 standing in for the facade an HTS token exposes.
/// Only the surface Syndication.sol actually touches.
contract MockHtsToken {
    string public name;
    string public symbol;
    uint8 public decimals;
    uint256 public totalSupply;
    address public immutable hts;
    address public immutable treasury;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor(string memory n, string memory s, uint8 d, address treasury_) {
        name = n;
        symbol = s;
        decimals = d;
        hts = msg.sender;
        treasury = treasury_;
    }

    function transfer(address to, uint256 v) external returns (bool) {
        _move(msg.sender, to, v);
        return true;
    }

    function approve(address sp, uint256 v) external returns (bool) {
        allowance[msg.sender][sp] = v;
        emit Approval(msg.sender, sp, v);
        return true;
    }

    function transferFrom(address f, address t, uint256 v) external returns (bool) {
        uint256 a = allowance[f][msg.sender];
        require(a >= v, "allowance");
        if (a != type(uint256).max) allowance[f][msg.sender] = a - v;
        _move(f, t, v);
        return true;
    }

    function mintTo(address to, uint256 v) external {
        require(msg.sender == hts, "only hts");
        totalSupply += v;
        balanceOf[to] += v;
        emit Transfer(address(0), to, v);
    }

    function burnFrom(address from, uint256 v) external {
        require(msg.sender == hts, "only hts");
        require(balanceOf[from] >= v, "balance");
        balanceOf[from] -= v;
        totalSupply -= v;
        emit Transfer(from, address(0), v);
    }

    function _move(address f, address t, uint256 v) internal {
        require(balanceOf[f] >= v, "balance");
        balanceOf[f] -= v;
        balanceOf[t] += v;
        emit Transfer(f, t, v);
    }
}

/// Stands in for the HTS system contract at 0x167 during local tests.
///
/// It is `vm.etch`ed to 0x167, so it must hold no constructor state — all of
/// its storage is written at the precompile address after etching.
///
/// Return encodings are `(int32, ...)`, matching exactly what
/// HederaTokenService.sol's helpers decode. Getting this wrong produces a
/// silent UNKNOWN response code rather than a revert, which is precisely the
/// class of bug the response-code checks in Syndication.sol exist to catch.
contract MockHts {
    int32 internal constant SUCCESS = 22;
    int32 internal constant TOKEN_ALREADY_ASSOCIATED = 194;
    int32 internal constant INVALID_TOKEN_ID = 167;

    mapping(address => address) public treasuryOf; // token => treasury
    mapping(address => mapping(address => bool)) public associated; // account => token
    uint256 public failMintTimes; // test lever: make the next N mints fail

    function setFailMintTimes(uint256 n) external {
        failMintTimes = n;
    }

    function associateToken(address account, address token) external returns (int32) {
        if (associated[account][token]) return TOKEN_ALREADY_ASSOCIATED;
        associated[account][token] = true;
        return SUCCESS;
    }

    function createFungibleToken(
        IHederaTokenService.HederaToken memory token,
        int64, /* initialTotalSupply */
        int32 decimals
    ) external payable returns (int32, address) {
        MockHtsToken t =
            new MockHtsToken(token.name, token.symbol, uint8(uint32(decimals)), token.treasury);
        treasuryOf[address(t)] = token.treasury;
        associated[token.treasury][address(t)] = true;
        return (SUCCESS, address(t));
    }

    function mintToken(address token, int64 amount, bytes[] memory)
        external
        returns (int32, int64, int64[] memory)
    {
        int64[] memory serials = new int64[](0);
        if (failMintTimes > 0) {
            failMintTimes -= 1;
            return (INVALID_TOKEN_ID, int64(0), serials);
        }
        address treasury = treasuryOf[token];
        if (treasury == address(0)) return (INVALID_TOKEN_ID, int64(0), serials);
        MockHtsToken(token).mintTo(treasury, uint256(uint64(amount)));
        return (SUCCESS, int64(uint64(MockHtsToken(token).totalSupply())), serials);
    }

    function burnToken(address token, int64 amount, int64[] memory) external returns (int32, int64) {
        address treasury = treasuryOf[token];
        if (treasury == address(0)) return (INVALID_TOKEN_ID, int64(0));
        MockHtsToken(token).burnFrom(treasury, uint256(uint64(amount)));
        return (SUCCESS, int64(uint64(MockHtsToken(token).totalSupply())));
    }
}
