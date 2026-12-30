import Foundation

@main
enum ReceiptCryptoInterop {
  struct Challenge: Decodable {
    let publicKey: String
    let nonce: String
    let replyNonce: String
    let aad: String
    let ciphertext: String
    let damagedCiphertext: String
  }

  static func main() throws {
    let crypto = ReceiptCrypto()
    let agreement = crypto.createAgreement()
    guard let publicKey = agreement["publicKey"], let handle = agreement["handle"] else {
      fatalError("missing native agreement")
    }
    FileHandle.standardOutput.write(Data((publicKey + "\n").utf8))
    guard let line = readLine() else { fatalError("missing Web Crypto challenge") }
    let peer = try JSONDecoder().decode(Challenge.self, from: Data(line.utf8))
    let key = try crypto.deriveSecret(handle, peer.publicKey)
    let plaintext = try crypto.crypt(encrypt: false, key: key, iv: peer.nonce, aad: peer.aad, input: peer.ciphertext)
    let reply = try crypto.crypt(encrypt: true, key: key, iv: peer.replyNonce, aad: peer.aad, input: plaintext)
    guard (try? crypto.crypt(encrypt: false, key: key, iv: peer.nonce, aad: peer.aad, input: peer.damagedCiphertext)) == nil,
          (try? crypto.crypt(encrypt: false, key: key, iv: peer.nonce, aad: "", input: peer.ciphertext)) == nil,
          (try? crypto.crypt(encrypt: true, key: key, iv: "", aad: peer.aad, input: plaintext)) == nil else {
      fatalError("invalid receipt parameters accepted")
    }
    var offCurve = Data(repeating: 0, count: 65)
    offCurve[0] = 4
    guard (try? crypto.deriveSecret(handle, encodeBase64Url(offCurve))) == nil else {
      fatalError("invalid peer point accepted")
    }
    crypto.close(handle)
    guard (try? crypto.deriveSecret(handle, peer.publicKey)) == nil else {
      fatalError("released agreement still derived a secret")
    }
    print(reply)
  }
}
