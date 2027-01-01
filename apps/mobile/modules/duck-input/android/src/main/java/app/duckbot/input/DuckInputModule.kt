package app.duckbot.input

import android.graphics.Rect
import android.media.AudioManager
import android.net.ConnectivityManager
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.InputMethodManager
import android.webkit.WebView
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class DuckInputModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("DuckInput")

    Function("saveData") {
      val network = appContext.reactContext?.getSystemService(ConnectivityManager::class.java)
      network?.isActiveNetworkMetered == true &&
        network.restrictBackgroundStatus != ConnectivityManager.RESTRICT_BACKGROUND_STATUS_DISABLED
    }

    // A call can silence the microphone while the chat stays in front.
    Function("inCall") {
      when (appContext.reactContext?.getSystemService(AudioManager::class.java)?.mode) {
        AudioManager.MODE_RINGTONE, AudioManager.MODE_IN_CALL, AudioManager.MODE_IN_COMMUNICATION -> true
        else -> false
      }
    }

    AsyncFunction("showKeyboard") {
      val root = appContext.currentActivity?.window?.decorView ?: return@AsyncFunction Unit
      val editor = findEditor(root) ?: return@AsyncFunction Unit
      focusEditor(editor, 30)
      Unit
    }.runOnQueue(Queues.MAIN)
  }

  // The fading Reply dialog can still own the window when the Quote appears.
  private fun focusEditor(editor: WebView, framesLeft: Int) {
    if (!editor.isAttachedToWindow || !editor.isShown) return
    if (!editor.hasWindowFocus()) {
      if (framesLeft > 0) editor.postOnAnimation { focusEditor(editor, framesLeft - 1) }
      return
    }
    editor.requestFocus()
    editor.post {
      if (editor.hasWindowFocus() && editor.isFocused) {
        editor.context.getSystemService(InputMethodManager::class.java)?.showSoftInput(editor, 0)
      }
    }
  }

  // Expo keeps earlier routes mounted. Use only the visible Composer.
  private fun findEditor(view: View, inside: Boolean = false): WebView? {
    if (!view.isShown || !view.getGlobalVisibleRect(Rect())) return null
    if (inside && view is WebView) return view
    if (view is ViewGroup) {
      val composer = inside || view.tag == "duckbot-composer-editor"
      for (index in view.childCount - 1 downTo 0) {
        findEditor(view.getChildAt(index), composer)?.let { return it }
      }
    }
    return null
  }
}
