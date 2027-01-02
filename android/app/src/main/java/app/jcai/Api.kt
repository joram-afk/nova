package app.jcai

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.TimeZone

private const val DB = "https://xgmzmswixpgpketgxbwr.supabase.co"
private const val SITE = "https://joecopilot.vercel.app"

data class Chat(val id: String, val title: String)
data class Note(val kind: String, val content: String, val id: String = "")

/** The same accounts, chats and AI server as the website. All calls block, so run them off the main thread. */
class Api(context: Context) {
    private val store = context.getSharedPreferences("auth", Context.MODE_PRIVATE)
    val signedIn get() = store.contains("access")
    var settings = JSONObject() // the account's preferences, shared with the website
        private set

    fun user(): JSONObject = JSONObject(authed("GET", "$DB/auth/v1/user")).also {
        settings = it.optJSONObject("user_metadata")?.optJSONObject("settings") ?: JSONObject()
    }
    fun updateUser(body: JSONObject) { authed("PUT", "$DB/auth/v1/user", body.toString()) }
    fun saveSetting(key: String, value: Any) {
        user() // start from the newest copy, so changes made on the website are kept
        settings.put(key, value)
        updateUser(JSONObject().put("data", JSONObject().put("settings", settings)))
    }
    fun deleteAllChats() { authed("DELETE", "$DB/rest/v1/sessions?id=not.is.null") }
    fun deleteAccount() { authed("POST", "$SITE/api/delete-account", "{}") }

    private fun call(method: String, url: String, body: String?, token: String?): Pair<Int, String> {
        val c = URL(url).openConnection() as HttpURLConnection
        c.requestMethod = method // Android accepts PATCH
        c.connectTimeout = 20_000
        c.readTimeout = 90_000
        c.setRequestProperty("apikey", BuildConfig.SUPABASE_KEY)
        c.setRequestProperty("Content-Type", "application/json")
        c.setRequestProperty("Prefer", "return=representation")
        if (token != null) c.setRequestProperty("Authorization", "Bearer $token")
        return try {
            if (body != null) {
                c.doOutput = true
                c.outputStream.use { it.write(body.toByteArray()) }
            }
            val code = c.responseCode
            val stream = if (code < 400) c.inputStream else c.errorStream
            code to (stream?.bufferedReader()?.use { it.readText() } ?: "")
        } finally {
            c.disconnect()
        }
    }

    private fun fail(code: Int, text: String): Nothing {
        val j = runCatching { JSONObject(text) }.getOrNull()
        val message = listOf("error_description", "msg", "message", "error")
            .firstNotNullOfOrNull { k -> j?.optString(k)?.takeIf { it.isNotBlank() } }
        error(message ?: "Request failed ($code)")
    }

    private fun token(grant: String, body: JSONObject) {
        val (code, text) = call("POST", "$DB/auth/v1/token?grant_type=$grant", body.toString(), null)
        if (code >= 400) fail(code, text)
        val j = JSONObject(text)
        store.edit().putString("access", j.getString("access_token")).putString("refresh", j.getString("refresh_token")).apply()
    }

    fun signIn(email: String, password: String) =
        token("password", JSONObject().put("email", email.trim()).put("password", password))

    /** True when the account is ready now; false when an email confirmation is needed first. */
    fun signUp(email: String, password: String): Boolean {
        val (code, text) = call("POST", "$DB/auth/v1/signup", JSONObject().put("email", email.trim()).put("password", password).toString(), null)
        if (code >= 400) fail(code, text)
        if (!JSONObject(text).has("access_token")) return false
        signIn(email, password)
        return true
    }

    // Google sign-in happens in the browser. The one-time verifier means only this app can finish it (PKCE).
    fun googleUrl(): String {
        val verifier = android.util.Base64.encodeToString(ByteArray(48).also { java.security.SecureRandom().nextBytes(it) }, 11)
        store.edit().putString("verifier", verifier).apply()
        val challenge = android.util.Base64.encodeToString(java.security.MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray()), 11)
        return "$DB/auth/v1/authorize?provider=google&redirect_to=app.jcai://login&code_challenge=$challenge&code_challenge_method=s256"
    }
    fun finishGoogle(code: String) =
        token("pkce", JSONObject().put("auth_code", code).put("code_verifier", store.getString("verifier", "")))

    fun rename(chat: String, title: String) { authed("PATCH", "$DB/rest/v1/sessions?id=eq.$chat", JSONObject().put("title", title).toString()) }

    fun signOut() = store.edit().clear().apply()

    /** A signed-in request. An expired sign-in is renewed once. */
    private fun authed(method: String, url: String, body: String? = null): String {
        var (code, text) = call(method, url, body, store.getString("access", null))
        if (code == 401) {
            token("refresh_token", JSONObject().put("refresh_token", store.getString("refresh", "")))
            call(method, url, body, store.getString("access", null)).let { code = it.first; text = it.second }
        }
        if (code >= 400) fail(code, text)
        return text
    }

    private fun <T> list(text: String, item: (JSONObject) -> T): List<T> {
        val a = JSONArray(text)
        return List(a.length()) { item(a.getJSONObject(it)) }
    }

    fun chats() = list(authed("GET", "$DB/rest/v1/sessions?select=id,title&order=created_at.desc")) {
        Chat(it.getString("id"), it.getString("title"))
    }

    fun notes(chat: String) = list(authed("GET", "$DB/rest/v1/notes?select=id,kind,content&session_id=eq.$chat&order=created_at.asc")) {
        Note(it.getString("kind"), it.getString("content"), it.getString("id"))
    }

    fun newChat(title: String): Chat {
        val body = JSONObject().put("title", title.take(48)).put("mode", "Meeting")
        val j = JSONArray(authed("POST", "$DB/rest/v1/sessions", body.toString())).getJSONObject(0)
        return Chat(j.getString("id"), j.getString("title"))
    }

    fun remove(table: String, id: String) { authed("DELETE", "$DB/rest/v1/$table?id=eq.$id") }

    fun save(chat: String, note: Note): Note {
        val saved = authed("POST", "$DB/rest/v1/notes", JSONObject().put("session_id", chat).put("kind", note.kind).put("content", note.content).toString())
        return note.copy(id = JSONArray(saved).getJSONObject(0).getString("id"))
    }

    fun askImages(jpegs: List<ByteArray>, history: List<Note>): String {
        fun b64(d: ByteArray) = android.util.Base64.encodeToString(d, android.util.Base64.NO_WRAP)
        val notes = JSONArray()
        history.takeLast(12).forEach { notes.put(JSONObject().put("kind", it.kind).put("content", it.content)) }
        val body = JSONObject().put("task", "image").put("mode", "Meeting").put("style", "short").put("notes", notes)
            .put("image", b64(jpegs.first())).put("images", JSONArray(jpegs.drop(1).map { b64(it) })).put("timeZone", TimeZone.getDefault().id)
        return JSONObject(authed("POST", "$SITE/api/assist", body.toString())).getString("text")
    }

    fun ask(history: List<Note>, web: Boolean): String {
        val notes = JSONArray()
        history.takeLast(20).forEach { notes.put(JSONObject().put("kind", it.kind).put("content", it.content)) }
        val body = JSONObject().put("mode", "Meeting").put("notes", notes).put("style", settings.optString("style", "short")).put("web", web).put("timeZone", TimeZone.getDefault().id)
        return JSONObject(authed("POST", "$SITE/api/assist", body.toString())).getString("text")
    }
}
