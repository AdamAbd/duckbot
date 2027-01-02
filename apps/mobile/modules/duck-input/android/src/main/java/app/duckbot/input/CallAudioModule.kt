package app.duckbot.input

import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.PowerManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** A foreground call uses Android's communication route, including the selected headset. */
@Suppress("DEPRECATION")
class CallAudioModule : Module() {
  private var audio: AudioManager? = null
  private var screen: PowerManager.WakeLock? = null
  private var abandon: (() -> Unit)? = null

  override fun definition() = ModuleDefinition {
    Name("DuckCallAudio")
    Events("interrupted")
    Function("start") { start() }
    Function("stop") { stop() }
    OnActivityEntersBackground { interrupt() }
    OnDestroy { stop() }
  }

  @Synchronized
  private fun start(): Boolean {
    val context = appContext.reactContext ?: return false
    val power = context.getSystemService(PowerManager::class.java) ?: return false
    val manager = context.getSystemService(AudioManager::class.java) ?: return false
    if (audio != null || manager.mode != AudioManager.MODE_NORMAL) return false
    val listener = AudioManager.OnAudioFocusChangeListener { change ->
      if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
        interrupt()
      }
    }
    val result = if (Build.VERSION.SDK_INT >= 26) {
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        .setAudioAttributes(AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
          .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
        .setOnAudioFocusChangeListener(listener)
        .build()
      abandon = { manager.abandonAudioFocusRequest(request) }
      manager.requestAudioFocus(request)
    } else {
      abandon = { manager.abandonAudioFocus(listener) }
      manager.requestAudioFocus(listener, AudioManager.STREAM_VOICE_CALL, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
    }
    if (result != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
      abandon = null
      return false
    }
    audio = manager
    return try {
      manager.mode = AudioManager.MODE_IN_COMMUNICATION
      // The full call uses a separate Modal window. Keep both views awake until stop().
      screen = power.newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK, "DuckBot:LiveCall").apply {
        acquire()
      }
      true
    } catch (_: SecurityException) {
      stop()
      false
    }
  }

  @Synchronized
  private fun interrupt() {
    if (audio == null) return
    stop()
    sendEvent("interrupted", emptyMap<String, Any>())
  }

  @Synchronized
  private fun stop() {
    val manager = audio ?: return
    audio = null
    screen?.let { if (it.isHeld) it.release() }
    screen = null
    manager.mode = AudioManager.MODE_NORMAL
    abandon?.invoke()
    abandon = null
  }
}
