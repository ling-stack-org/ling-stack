package expo.modules.lingdeviceble

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class GattReplyTest {
  @Test
  fun synchronousCallbacksCompleteTheRegisteredRequest() = runBlocking {
    val operation = GattReply<String>()
    assertEquals("readback", operation.await { operation.succeed("readback"); true })
    val failure = assertThrows(IllegalStateException::class.java) {
      runBlocking { operation.await { operation.fail("ble_disconnected"); true } }
    }
    assertEquals("ble_disconnected", failure.message)
  }

  @Test
  fun cancellationAndRejectedStartsReleaseThePendingReply() = runBlocking {
    val operation = GattReply<Int>()
    val started = CompletableDeferred<Unit>()
    val first = async { operation.await { started.complete(Unit); true } }
    started.await()
    val busy = assertThrows(IllegalStateException::class.java) { runBlocking { operation.await { true } } }
    assertEquals("ble_operation_in_progress", busy.message)
    first.cancelAndJoin()
    val rejected = assertThrows(IllegalStateException::class.java) { runBlocking { operation.await { false } } }
    assertEquals("ble_operation_failed", rejected.message)
    assertEquals(42, operation.await { operation.succeed(42); true })
  }
}
