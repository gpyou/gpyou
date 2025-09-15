package main

import (
	"context"
	"crypto/ecdsa"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"math/big"
	"net/http"
	"os"
	"strings"
	// "time"

	"github.com/ethereum/go-ethereum/accounts/abi"
	// "github.com/ethereum/go-ethereum/accounts/abi/bind"
	"github.com/ethereum/go-ethereum"
	"github.com/ethereum/go-ethereum/common"
	"github.com/ethereum/go-ethereum/core/types"
	"github.com/ethereum/go-ethereum/crypto"
	"github.com/ethereum/go-ethereum/ethclient"
)

// Minimal ABI fragments
const merklePayoutsABI = `[
  {"inputs":[{"internalType":"uint64","name":"","type":"uint64"}],"name":"epochs","outputs":[{"internalType":"bytes32","name":"merkleRoot","type":"bytes32"},{"internalType":"string","name":"manifestUri","type":"string"},{"internalType":"uint64","name":"submittedAt","type":"uint64"}],"stateMutability":"view","type":"function"},
  {"inputs":[{"internalType":"uint64","name":"","type":"uint64"},{"internalType":"address","name":"","type":"address"}],"name":"claimed","outputs":[{"internalType":"bool","name":"","type":"bool"}],"stateMutability":"view","type":"function"},
  {"inputs":[],"name":"TOKEN","outputs":[{"internalType":"address","name":"","type":"address"}],"stateMutability":"view","type":"function"},
  {"inputs":[{"internalType":"uint64","name":"epochId","type":"uint64"},{"internalType":"uint256","name":"amount","type":"uint256"},{"internalType":"bytes32[]","name":"proof","type":"bytes32[]"}],"name":"claim","outputs":[],"stateMutability":"nonpayable","type":"function"},
  {"inputs":[{"internalType":"uint64","name":"epochId","type":"uint64"},{"internalType":"address","name":"to","type":"address"},{"internalType":"uint256","name":"amount","type":"uint256"},{"internalType":"bytes32[]","name":"proof","type":"bytes32[]"}],"name":"claimTo","outputs":[],"stateMutability":"nonpayable","type":"function"}
]`

type Epoch struct {
	MerkleRoot  [32]byte
	ManifestURI string
	SubmittedAt uint64
}

type Manifest struct {
	EpochId       interface{} `json:"epochId"`
	MerkleRoot    string      `json:"merkleRoot"`
	ProofsBaseURI string      `json:"proofsBaseURI"`
}

type AccountProof struct {
	Amount string   `json:"amount"`
	Proof  []string `json:"proof"`
}

func ipfsToHTTP(uri string) string {
	if strings.HasPrefix(uri, "ipfs://") {
		gw := os.Getenv("IPFS_GATEWAY")
		if gw == "" {
			gw = "https://ipfs.io/ipfs/"
		}
		return strings.TrimRight(gw, "/") + "/" + strings.TrimPrefix(uri, "ipfs://")
	}
	return uri
}

func fetchJSON[T any](ctx context.Context, url string, out *T) error {
	req, _ := http.NewRequestWithContext(ctx, "GET", url, nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("http %d", resp.StatusCode)
	}
	dec := json.NewDecoder(resp.Body)
	return dec.Decode(out)
}

func checksum(addr string) (common.Address, error) {
	if !common.IsHexAddress(addr) {
		return common.Address{}, fmt.Errorf("invalid address")
	}
	return common.HexToAddress(addr), nil
}

func keccak(data []byte) [32]byte { return crypto.Keccak256Hash(data) }

func leafHash(account common.Address, amount *big.Int) [32]byte {
	// 20 bytes address + 32 bytes uint256
	b := make([]byte, 52)
	copy(b[0:20], account.Bytes())
	amt := amount.FillBytes(make([]byte, 32))
	copy(b[20:], amt)
	return keccak(b)
}

func verifyProof(leaf [32]byte, proof [][32]byte, root [32]byte) bool {
	h := leaf[:]
	for _, p := range proof {
		x := append(h, p[:]...)
		sum := keccak(x)
		h = sum[:]
	}
	return hex.EncodeToString(h) == hex.EncodeToString(root[:])
}

func mustABI() abi.ABI {
	a, err := abi.JSON(strings.NewReader(merklePayoutsABI))
	if err != nil {
		panic(err)
	}
	return a
}

func statusCmd(args []string) int {
	fs := flag.NewFlagSet("status", flag.ExitOnError)
	account := fs.String("account", "", "Account address 0x..")
	epochsCSV := fs.String("epochs", "", "Comma-separated epoch ids")
	rpcURL := fs.String("rpc", os.Getenv("RPC_URL"), "RPC URL")
	contract := fs.String("contract", os.Getenv("CLAIM_CONTRACT_ADDR"), "MerklePayouts contract")
	asJSON := fs.Bool("json", false, "JSON output")
	fs.Parse(args)
	if *account == "" || *contract == "" || *rpcURL == "" || *epochsCSV == "" {
		log.Printf("usage: gpy-claim status --account <0x..> --epochs <csv> --rpc <url> --contract <addr>")
		return 2
	}
	acc, err := checksum(*account)
	if err != nil {
		log.Printf("invalid account: %v", err)
		return 2
	}
	contractAddr, err := checksum(*contract)
	if err != nil {
		log.Printf("invalid contract: %v", err)
		return 2
	}
	epochs := []string{}
	for _, s := range strings.Split(*epochsCSV, ",") {
		t := strings.TrimSpace(s)
		if t != "" {
			epochs = append(epochs, t)
		}
	}
	client, err := ethclient.Dial(*rpcURL)
	if err != nil {
		log.Printf("rpc: %v", err)
		return 1
	}
	a := mustABI()
	ctx := context.Background()
	type Row struct {
		Epoch        string `json:"epoch"`
		Amount       string `json:"amountWei"`
		Claimed      bool   `json:"claimed"`
		Manifest     string `json:"manifest"`
		ProofPresent bool   `json:"proofPresent"`
	}
	out := []Row{}
	for _, eid := range epochs {
		// call epochs(eid)
		id := new(big.Int)
		_, ok := id.SetString(eid, 10)
		if !ok {
			log.Printf("bad epoch id: %s", eid)
			continue
		}
		data, _ := a.Pack("epochs", id)
		res, err := client.CallContract(ctx, ethereum.CallMsg{To: &contractAddr, Data: data}, nil)
		if err != nil {
			log.Printf("epochs(%s): %v", eid, err)
			continue
		}
		// decode
		vals, err := a.Methods["epochs"].Outputs.Unpack(res)
		if err != nil {
			log.Printf("decode: %v", err)
			continue
		}
		root := vals[0].([32]byte)
		manifestURI := vals[1].(string)
		if root == ([32]byte{}) {
			continue
		}
		manifest := Manifest{}
		if err := fetchJSON(ctx, ipfsToHTTP(manifestURI), &manifest); err != nil {
			out = append(out, Row{Epoch: eid, Amount: "0", Claimed: false, Manifest: manifestURI, ProofPresent: false})
			continue
		}
		// fetch proof
		proofURL := ipfsToHTTP(strings.TrimRight(manifest.ProofsBaseURI, "/")) + "/proofs/" + strings.ToLower(acc.Hex()) + ".json"
		ap := AccountProof{}
		hasProof := fetchJSON(ctx, proofURL, &ap) == nil
		claimed := false
		// call claimed
		data2, _ := a.Pack("claimed", id, acc)
		res2, err := client.CallContract(ctx, ethereum.CallMsg{To: &contractAddr, Data: data2}, nil)
		if err == nil {
			vals2, err := a.Methods["claimed"].Outputs.Unpack(res2)
			if err == nil {
				claimed = vals2[0].(bool)
			}
		}
		amt := "0"
		if hasProof {
			amt = ap.Amount
		}
		out = append(out, Row{Epoch: eid, Amount: amt, Claimed: claimed, Manifest: manifestURI, ProofPresent: hasProof})
	}
	if *asJSON {
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		_ = enc.Encode(out)
	} else {
		for _, r := range out {
			fmt.Printf("epoch=%s amountWei=%s claimed=%v manifest=%s proof=%v\n", r.Epoch, r.Amount, r.Claimed, r.Manifest, r.ProofPresent)
		}
	}
	return 0
}

func verifyCmd(args []string) int {
	fs := flag.NewFlagSet("verify", flag.ExitOnError)
	epoch := fs.String("epoch", "", "Epoch id")
	account := fs.String("account", "", "Account 0x..")
	manifestURI := fs.String("manifest", "", "Override manifest URI")
	rpcURL := fs.String("rpc", os.Getenv("RPC_URL"), "RPC URL")
	contract := fs.String("contract", os.Getenv("CLAIM_CONTRACT_ADDR"), "MerklePayouts contract")
	fs.Parse(args)
	if *epoch == "" || *account == "" || *contract == "" || *rpcURL == "" {
		log.Printf("usage: gpy-claim verify --epoch <id> --account <0x..> --rpc <url> --contract <addr>")
		return 2
	}
	acc, _ := checksum(*account)
	contractAddr, _ := checksum(*contract)
	id := new(big.Int)
	id.SetString(*epoch, 10)
	client, err := ethclient.Dial(*rpcURL)
	if err != nil {
		log.Printf("rpc: %v", err)
		return 1
	}
	a := mustABI()
	ctx := context.Background()
	// get root/manifest if not provided
	if *manifestURI == "" {
		data, _ := a.Pack("epochs", id)
		res, err := client.CallContract(ctx, ethereum.CallMsg{To: &contractAddr, Data: data}, nil)
		if err != nil {
			log.Printf("epochs: %v", err)
			return 1
		}
		vals3, _ := a.Methods["epochs"].Outputs.Unpack(res)
		*manifestURI = vals3[1].(string)
	}
	mani := Manifest{}
	if err := fetchJSON(ctx, ipfsToHTTP(*manifestURI), &mani); err != nil {
		log.Printf("manifest: %v", err)
		return 1
	}
	ap := AccountProof{}
	proofURL := ipfsToHTTP(strings.TrimRight(mani.ProofsBaseURI, "/")) + "/proofs/" + strings.ToLower(acc.Hex()) + ".json"
	if err := fetchJSON(ctx, proofURL, &ap); err != nil {
		log.Printf("proof not found")
		return 1
	}
	// convert
	amount, _ := new(big.Int).SetString(ap.Amount, 10)
	proof := make([][32]byte, 0, len(ap.Proof))
	for _, h := range ap.Proof {
		b, _ := hex.DecodeString(strings.TrimPrefix(h, "0x"))
		var arr [32]byte
		copy(arr[:], b)
		proof = append(proof, arr)
	}
	// need root
	data, _ := a.Pack("epochs", id)
	res, err := client.CallContract(ctx, ethereum.CallMsg{To: &contractAddr, Data: data}, nil)
	if err != nil {
		log.Printf("epochs: %v", err)
		return 1
	}
	vals4, _ := a.Methods["epochs"].Outputs.Unpack(res)
	root := vals4[0].([32]byte)
	ok := verifyProof(leafHash(acc, amount), proof, root)
	if !ok {
		fmt.Println("Verification FAILED")
		return 1
	}
	fmt.Println("Verification OK")
	return 0
}

func claimCmd(args []string) int {
	fs := flag.NewFlagSet("claim", flag.ExitOnError)
	epoch := fs.String("epoch", "", "Epoch id")
	account := fs.String("account", "", "Account 0x..")
	to := fs.String("to", "", "Recipient 0x.. (claimTo)")
	manifestURI := fs.String("manifest", "", "Override manifest URI")
	rpcURL := fs.String("rpc", os.Getenv("RPC_URL"), "RPC URL")
	contractStr := fs.String("contract", os.Getenv("CLAIM_CONTRACT_ADDR"), "MerklePayouts contract")
	keyHex := fs.String("key", os.Getenv("PRIVATE_KEY"), "Private key hex")
	dryRun := fs.Bool("dry-run", false, "Dry run without broadcasting")
	fs.Parse(args)
	if *epoch == "" || *account == "" || *contractStr == "" || *rpcURL == "" {
		log.Printf("usage: gpy-claim claim --epoch <id> --account <0x..> --rpc <url> --contract <addr> --key <hex> [--to <0x..>] [--dry-run]")
		return 2
	}
	acc, _ := checksum(*account)
	contractAddr, _ := checksum(*contractStr)
	id := new(big.Int)
	id.SetString(*epoch, 10)
	client, err := ethclient.Dial(*rpcURL)
	if err != nil {
		log.Printf("rpc: %v", err)
		return 1
	}
	a := mustABI()
	ctx := context.Background()
	// manifest & proof
	m := Manifest{}
	if *manifestURI == "" {
		data, _ := a.Pack("epochs", id)
		res, err := client.CallContract(ctx, ethereum.CallMsg{To: &contractAddr, Data: data}, nil)
		if err != nil {
			log.Printf("epochs: %v", err)
			return 1
		}
		vals5, _ := a.Methods["epochs"].Outputs.Unpack(res)
		*manifestURI = vals5[1].(string)
	}
	if err := fetchJSON(ctx, ipfsToHTTP(*manifestURI), &m); err != nil {
		log.Printf("manifest: %v", err)
		return 1
	}
	ap := AccountProof{}
	proofURL := ipfsToHTTP(strings.TrimRight(m.ProofsBaseURI, "/")) + "/proofs/" + strings.ToLower(acc.Hex()) + ".json"
	if err := fetchJSON(ctx, proofURL, &ap); err != nil {
		log.Printf("proof not found")
		return 1
	}
	amount, _ := new(big.Int).SetString(ap.Amount, 10)
	proof := make([][32]byte, 0, len(ap.Proof))
	for _, h := range ap.Proof {
		b, _ := hex.DecodeString(strings.TrimPrefix(h, "0x"))
		var arr [32]byte
		copy(arr[:], b)
		proof = append(proof, arr)
	}
	// on-chain root
	data, _ := a.Pack("epochs", id)
	res, err := client.CallContract(ctx, ethereum.CallMsg{To: &contractAddr, Data: data}, nil)
	if err != nil {
		log.Printf("epochs: %v", err)
		return 1
	}
	vals6, _ := a.Methods["epochs"].Outputs.Unpack(res)
	root := vals6[0].([32]byte)
	if !verifyProof(leafHash(acc, amount), proof, root) {
		log.Printf("local verify failed; aborting")
		return 1
	}
	// already claimed?
	data2, _ := a.Pack("claimed", id, acc)
	res2, err := client.CallContract(ctx, ethereum.CallMsg{To: &contractAddr, Data: data2}, nil)
	if err == nil {
		vals7, err := a.Methods["claimed"].Outputs.Unpack(res2)
		if err == nil && vals7[0].(bool) {
			log.Printf("already claimed")
			return 1
		}
	}
	// build tx data
	var calldata []byte
	if *to != "" {
		toAddr, err := checksum(*to)
		if err != nil {
			log.Printf("invalid --to: %v", err)
			return 2
		}
		calldata, _ = a.Pack("claimTo", id, toAddr, amount, proof)
	} else {
		calldata, _ = a.Pack("claim", id, amount, proof)
	}
	if *dryRun {
		// Print calldata hash and estimate gas
		h := sha256.Sum256(calldata)
		msg := ethereum.CallMsg{To: &contractAddr, From: acc, Data: calldata}
		gas, _ := client.EstimateGas(ctx, msg)
		fmt.Printf("calldata_sha256=0x%x gas_estimate=%d\n", h[:], gas)
		return 0
	}
	// sign & send
	if *keyHex == "" {
		log.Printf("--key or PRIVATE_KEY is required when not using --dry-run")
		return 2
	}
	pk, err := crypto.HexToECDSA(strings.TrimPrefix(*keyHex, "0x"))
	if err != nil {
		log.Printf("bad key: %v", err)
		return 2
	}
    from := crypto.PubkeyToAddress(*pk.Public().(*ecdsa.PublicKey))
	chainId, err := client.ChainID(ctx)
	if err != nil {
		log.Printf("chain id: %v", err)
		return 1
	}
	nonce, err := client.PendingNonceAt(ctx, from)
	if err != nil {
		log.Printf("nonce: %v", err)
		return 1
	}
	gasTipCap, _ := client.SuggestGasTipCap(ctx)
	gasFeeCap, _ := client.SuggestGasPrice(ctx)
	msg := ethereum.CallMsg{To: &contractAddr, From: from, Data: calldata}
	gasLimit, err := client.EstimateGas(ctx, msg)
	if err != nil {
		log.Printf("estimate: %v", err)
		return 1
	}
	tx := types.NewTx(&types.DynamicFeeTx{ChainID: chainId, Nonce: nonce, GasTipCap: gasTipCap, GasFeeCap: gasFeeCap, Gas: gasLimit, To: &contractAddr, Value: big.NewInt(0), Data: calldata})
	signed, err := types.SignTx(tx, types.LatestSignerForChainID(chainId), pk)
	if err != nil {
		log.Printf("sign: %v", err)
		return 1
	}
	if err := client.SendTransaction(ctx, signed); err != nil {
		log.Printf("send: %v", err)
		return 1
	}
	fmt.Printf("tx=%s\n", signed.Hash().Hex())
	return 0
}

// no-op helper removed

func main() {
	log.SetFlags(0)
	if len(os.Args) < 2 {
		fmt.Println("usage: gpy-claim <status|verify|claim> [flags]")
		os.Exit(2)
	}
	cmd := os.Args[1]
	var code int
	switch cmd {
	case "status":
		code = statusCmd(os.Args[2:])
	case "verify":
		code = verifyCmd(os.Args[2:])
	case "claim":
		code = claimCmd(os.Args[2:])
	default:
		fmt.Println("unknown command")
		code = 2
	}
	os.Exit(code)
}
