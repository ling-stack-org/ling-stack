package expo.modules.lingsecuredevicekey

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import android.util.Base64
import java.security.SecureRandom
import javax.crypto.Cipher

class LingSecureDeviceKeyModule : Module() {
  private val store = AndroidKeystoreP256KeyStore()
  private val receipts = ReceiptCrypto()

  override fun definition() = ModuleDefinition {
    Name("LingSecureDeviceKey")

    AsyncFunction("randomBytes") { length: Int ->
      require(length in 0..65536) { "invalid_secure_random_length" }
      val bytes = ByteArray(length)
      SecureRandom().nextBytes(bytes)
      Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
    }

    AsyncFunction("createReceiptAgreement") { receipts.createAgreement() }
    AsyncFunction("deriveReceiptSecret") { handle: String, peer: String -> receipts.deriveSecret(handle, peer) }
    AsyncFunction("closeReceiptAgreement") { handle: String -> receipts.close(handle) }
    AsyncFunction("encryptReceipt") { key: String, iv: String, aad: String, input: String ->
      receipts.crypt(Cipher.ENCRYPT_MODE, key, iv, aad, input)
    }
    AsyncFunction("decryptReceipt") { key: String, iv: String, aad: String, input: String ->
      receipts.crypt(Cipher.DECRYPT_MODE, key, iv, aad, input)
    }
    OnDestroy { receipts.closeAll() }

    AsyncFunction("generateOrLoad") { keyId: String ->
      store.generateOrLoad(keyId)
    }

    AsyncFunction("sign") { keyId: String, messageBase64Url: String ->
      store.sign(keyId, messageBase64Url)
    }

    AsyncFunction("verify") { publicJwk: Map<String, String>, messageBase64Url: String, signatureBase64Url: String ->
      store.verify(publicJwk, messageBase64Url, signatureBase64Url)
    }

    AsyncFunction("delete") { keyId: String ->
      store.delete(keyId)
    }
  }
}
