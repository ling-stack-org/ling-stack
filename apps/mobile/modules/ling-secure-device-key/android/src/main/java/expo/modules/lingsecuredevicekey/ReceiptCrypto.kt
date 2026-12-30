package expo.modules.lingsecuredevicekey

import java.math.BigInteger
import java.security.KeyFactory
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPublicKeySpec
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

internal class ReceiptCrypto {
  private val agreements = mutableMapOf<String, KeyPair>()

  @Synchronized
  fun createAgreement(): Map<String, String> {
    val generator = KeyPairGenerator.getInstance("EC")
    generator.initialize(ECGenParameterSpec("secp256r1"))
    val pair = generator.generateKeyPair()
    val point = (pair.public as ECPublicKey).w
    val handle = UUID.randomUUID().toString()
    agreements[handle] = pair
    return mapOf("handle" to handle, "publicKey" to encodeBase64Url(byteArrayOf(4) + unsignedCoordinate(point.affineX) + unsignedCoordinate(point.affineY)))
  }

  @Synchronized
  fun deriveSecret(handle: String, peer: String): String {
    val pair = checkNotNull(agreements[handle]) { "receipt_agreement_closed" }
    val bytes = decodeBase64Url(peer)
    require(bytes.size == 65 && bytes[0] == 4.toByte()) { "invalid_receipt_public_key" }
    val point = ECPoint(BigInteger(1, bytes.copyOfRange(1, 33)), BigInteger(1, bytes.copyOfRange(33, 65)))
    val spec = ECPublicKeySpec(point, (pair.public as ECPublicKey).params)
    val key = KeyFactory.getInstance("EC").generatePublic(spec)
    val agreement = KeyAgreement.getInstance("ECDH")
    agreement.init(pair.private)
    agreement.doPhase(key, true)
    val secret = agreement.generateSecret()
    try {
      check(secret.size == 32) { "invalid_receipt_secret_length" }
      return encodeBase64Url(secret)
    } finally { secret.fill(0) }
  }

  @Synchronized fun close(handle: String) { agreements.remove(handle) }
  @Synchronized fun closeAll() { agreements.clear() }

  fun crypt(mode: Int, key: String, iv: String, aad: String, input: String): String {
    val material = decodeBase64Url(key)
    try {
      val nonce = decodeBase64Url(iv)
      require(material.size == 32 && nonce.size == 12) { "invalid_receipt_aead_parameters" }
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(mode, SecretKeySpec(material, "AES"), GCMParameterSpec(128, nonce))
      cipher.updateAAD(decodeBase64Url(aad))
      return encodeBase64Url(cipher.doFinal(decodeBase64Url(input)))
    } finally { material.fill(0) }
  }
}
