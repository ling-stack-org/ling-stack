import ExpoModulesCore
import Foundation
import Security

public final class LingSecureDeviceKeyModule: Module {
  private let store = SecureEnclaveP256KeyStore()
  private let receipts = ReceiptCrypto()

  public func definition() -> ModuleDefinition {
    Name("LingSecureDeviceKey")

    AsyncFunction("randomBytes") { (length: Int) in
      guard length >= 0 && length <= 65_536 else {
        throw NSError(domain: "LingSecureDeviceKey", code: 1, userInfo: [NSLocalizedDescriptionKey: "invalid_secure_random_length"])
      }
      if length == 0 { return "" }
      var bytes = [UInt8](repeating: 0, count: length)
      guard SecRandomCopyBytes(kSecRandomDefault, length, &bytes) == errSecSuccess else {
        throw NSError(domain: "LingSecureDeviceKey", code: 2, userInfo: [NSLocalizedDescriptionKey: "secure_random_failed"])
      }
      return Data(bytes).base64EncodedString()
        .replacingOccurrences(of: "+", with: "-")
        .replacingOccurrences(of: "/", with: "_")
        .replacingOccurrences(of: "=", with: "")
    }

    AsyncFunction("createReceiptAgreement") { self.receipts.createAgreement() }
    AsyncFunction("deriveReceiptSecret") { (handle: String, peer: String) in try self.receipts.deriveSecret(handle, peer) }
    AsyncFunction("closeReceiptAgreement") { (handle: String) in self.receipts.close(handle) }
    AsyncFunction("encryptReceipt") { (key: String, iv: String, aad: String, input: String) in
      try self.receipts.crypt(encrypt: true, key: key, iv: iv, aad: aad, input: input)
    }
    AsyncFunction("decryptReceipt") { (key: String, iv: String, aad: String, input: String) in
      try self.receipts.crypt(encrypt: false, key: key, iv: iv, aad: aad, input: input)
    }
    OnDestroy { self.receipts.closeAll() }

    AsyncFunction("generateOrLoad") { (keyId: String) in
      try self.store.generateOrLoad(keyId: keyId)
    }

    AsyncFunction("sign") { (keyId: String, messageBase64Url: String) in
      try self.store.sign(keyId: keyId, messageBase64Url: messageBase64Url)
    }

    AsyncFunction("verify") { (publicJwk: [String: String], messageBase64Url: String, signatureBase64Url: String) in
      try self.store.verify(
        publicJwk: publicJwk,
        messageBase64Url: messageBase64Url,
        signatureBase64Url: signatureBase64Url
      )
    }

    AsyncFunction("delete") { (keyId: String) in
      try self.store.delete(keyId: keyId)
    }
  }
}
