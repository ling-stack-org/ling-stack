import CryptoKit
import Foundation

enum ReceiptCryptoError: Error {
  case agreementClosed, invalidParameters
}

final class ReceiptCrypto {
  private let lock = NSLock()
  private var agreements = [String: P256.KeyAgreement.PrivateKey]()

  func createAgreement() -> [String: String] {
    let key = P256.KeyAgreement.PrivateKey()
    let handle = UUID().uuidString
    lock.lock()
    defer { lock.unlock() }
    agreements[handle] = key
    return ["handle": handle, "publicKey": encodeBase64Url(key.publicKey.x963Representation)]
  }

  func deriveSecret(_ handle: String, _ peer: String) throws -> String {
    lock.lock()
    defer { lock.unlock() }
    guard let key = agreements[handle] else { throw ReceiptCryptoError.agreementClosed }
    let bytes = try decodeBase64Url(peer)
    guard bytes.count == 65, bytes.first == 4 else { throw ReceiptCryptoError.invalidParameters }
    let publicKey = try P256.KeyAgreement.PublicKey(x963Representation: bytes)
    let secret = try key.sharedSecretFromKeyAgreement(with: publicKey)
    return secret.withUnsafeBytes { encodeBase64Url(Data($0)) }
  }

  func close(_ handle: String) {
    lock.lock()
    defer { lock.unlock() }
    agreements.removeValue(forKey: handle)
  }

  func closeAll() {
    lock.lock()
    defer { lock.unlock() }
    agreements.removeAll()
  }

  func crypt(encrypt: Bool, key: String, iv: String, aad: String, input: String) throws -> String {
    let rawKey = try decodeBase64Url(key)
    let rawNonce = try decodeBase64Url(iv)
    guard rawKey.count == 32, rawNonce.count == 12 else { throw ReceiptCryptoError.invalidParameters }
    let symmetric = SymmetricKey(data: rawKey)
    let nonce = try AES.GCM.Nonce(data: rawNonce)
    let associated = try decodeBase64Url(aad)
    let data = try decodeBase64Url(input)
    if encrypt {
      let box = try AES.GCM.seal(data, using: symmetric, nonce: nonce, authenticating: associated)
      return encodeBase64Url(box.ciphertext + box.tag)
    }
    guard data.count >= 16 else { throw ReceiptCryptoError.invalidParameters }
    let box = try AES.GCM.SealedBox(nonce: nonce, ciphertext: data.dropLast(16), tag: data.suffix(16))
    return try encodeBase64Url(AES.GCM.open(box, using: symmetric, authenticating: associated))
  }
}
