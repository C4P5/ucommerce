// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// A well-behaved 6-decimal settlement token, standing in for 0.0.5449.
contract MockSettlement {
    string public name = "USD Coin";
    string public symbol = "USDC";
    uint8 public decimals = 6;
    uint256 public totalSupply;

    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor(uint8 d) {
        decimals = d;
    }

    function mint(address to, uint256 v) external {
        totalSupply += v;
        balanceOf[to] += v;
        emit Transfer(address(0), to, v);
    }

    function transfer(address to, uint256 v) external virtual returns (bool) {
        _move(msg.sender, to, v);
        return true;
    }

    function approve(address sp, uint256 v) external returns (bool) {
        allowance[msg.sender][sp] = v;
        emit Approval(msg.sender, sp, v);
        return true;
    }

    function transferFrom(address f, address t, uint256 v) external virtual returns (bool) {
        uint256 a = allowance[f][msg.sender];
        require(a >= v, "allowance");
        if (a != type(uint256).max) allowance[f][msg.sender] = a - v;
        _move(f, t, v);
        return true;
    }

    function _move(address f, address t, uint256 v) internal {
        require(balanceOf[f] >= v, "balance");
        balanceOf[f] -= v;
        balanceOf[t] += v;
        emit Transfer(f, t, v);
    }

    function _burn(address f, uint256 v) internal {
        balanceOf[f] -= v;
        totalSupply -= v;
        emit Transfer(f, address(0), v);
    }
}

/// A settlement token with a fractional custom fee — exactly what HTS lets a
/// token issuer configure. Delivers less than asked, which is how a pool
/// silently ends up under-backed.
contract FeeOnTransferSettlement is MockSettlement {
    uint256 public feeBps;

    constructor(uint8 d, uint256 feeBps_) MockSettlement(d) {
        feeBps = feeBps_;
    }

    function transferFrom(address f, address t, uint256 v) external override returns (bool) {
        uint256 a = allowance[f][msg.sender];
        require(a >= v, "allowance");
        if (a != type(uint256).max) allowance[f][msg.sender] = a - v;
        uint256 fee = (v * feeBps) / 10_000;
        _move(f, t, v - fee);
        _burn(f, fee);
        return true;
    }
}

/// Returns false instead of reverting. SafeERC20 must turn this into a revert.
contract SilentlyFailingSettlement is MockSettlement {
    constructor(uint8 d) MockSettlement(d) {}

    function transferFrom(address, address, uint256) external pure override returns (bool) {
        return false;
    }
}
