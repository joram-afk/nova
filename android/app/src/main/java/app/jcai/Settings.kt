package app.jcai

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

// The same names as the website, so a theme chosen in one place is used in both.
val THEMES = listOf("orbit", "midnight", "light", "ocean", "forest", "sunset", "rose")

fun scheme(id: String): ColorScheme {
    if (id == "light") return lightColorScheme(primary = Color(0xFF6A4DF0), background = Color(0xFFF3F4F8), surface = Color(0xFFF3F4F8),
        surfaceVariant = Color(0xFFE7E0FF), surfaceContainer = Color.White)
    val orbit = id == "orbit"
    val accent = Color(when (id) { "orbit" -> 0xFFFFB454; "ocean" -> 0xFF8FD3FF; "forest" -> 0xFF8FFFC0; "sunset" -> 0xFFFFB08A; "rose" -> 0xFFFF8FC0; else -> 0xFFA892FF })
    val back = Color(if (orbit) 0xFF07161A else 0xFF0C0D12)
    return darkColorScheme(primary = accent, onPrimary = Color(0xFF101014), secondary = Color(if (orbit) 0xFF56D6FF else 0xFF7FE0A8),
        background = back, surface = back, surfaceVariant = Color(if (orbit) 0xFF14343B else 0xFF221F38),
        surfaceContainer = Color(if (orbit) 0xFF0D2228 else 0xFF151823))
}

@Composable
fun SettingsScreen(api: Api, theme: String, onTheme: (String) -> Unit, close: () -> Unit, signOut: () -> Unit) {
    var page by remember { mutableStateOf("") }
    var user by remember { mutableStateOf<JSONObject?>(null) }
    var note by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    var rules by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var version by remember { mutableStateOf(0) } // redraws after a setting changes
    val scope = rememberCoroutineScope()
    val context = LocalContext.current

    fun work(done: String = "", block: () -> Unit) {
        note = ""
        scope.launch {
            runCatching { withContext(Dispatchers.IO) { block() } }
                .onSuccess { note = done; version++ }
                .onFailure { note = it.message ?: "Something went wrong" }
        }
    }
    LaunchedEffect(Unit) {
        work {
            val u = api.user()
            user = u
            name = u.optJSONObject("user_metadata")?.optString("display_name") ?: ""
            rules = api.settings.optString("instructions")
        }
    }
    BackHandler { if (page.isEmpty()) close() else page = "" }

    fun set(key: String, value: Any) = work { api.saveSetting(key, value) }

    Column(Modifier.fillMaxSize().systemBarsPadding().imePadding().verticalScroll(rememberScrollState()).padding(16.dp), Arrangement.spacedBy(12.dp)) {
        Row {
            IconButton(onClick = { note = ""; if (page.isEmpty()) close() else page = "" }) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, "Back") }
            Text(page.ifEmpty { "Settings" }, Modifier.padding(top = 10.dp), style = MaterialTheme.typography.titleLarge)
        }
        @Composable fun row(label: String, click: () -> Unit) =
            Card(Modifier.fillMaxWidth().clickable { note = ""; click() }) { Text(label, Modifier.padding(16.dp)) }
        @Composable fun choice(label: String, key: String, options: List<Pair<String, String>>, fallback: String) {
            Text(label)
            val now = if (version >= 0) api.settings.optString(key, fallback) else fallback
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { options.forEach { (value, title) -> FilterChip(now == value, { set(key, value) }, { Text(title) }) } }
        }
        when (page) {
            "" -> {
                Text(user?.optString("email") ?: "Loading…")
                listOf("Account", "Appearance", "Your JC AI", "Privacy", "About").forEach { label -> row(label) { page = label } }
                OutlinedButton(onClick = signOut, modifier = Modifier.fillMaxWidth()) { Text("Sign out") }
            }
            "Account" -> {
                OutlinedTextField(name, { name = it }, Modifier.fillMaxWidth(), label = { Text("Display name") })
                Button(onClick = { work("Name saved") { api.updateUser(JSONObject().put("data", JSONObject().put("display_name", name.trim()))) } }) { Text("Save name") }
                OutlinedTextField(password, { password = it }, Modifier.fillMaxWidth(), label = { Text("New password (6+ characters)") }, visualTransformation = PasswordVisualTransformation())
                Button(enabled = password.length >= 6, onClick = { work("Password changed") { api.updateUser(JSONObject().put("password", password)) } }) { Text("Update password") }
                Text("To delete, type DELETE here first. It cannot be undone.")
                OutlinedTextField(confirm, { confirm = it }, Modifier.fillMaxWidth(), singleLine = true)
                OutlinedButton(enabled = confirm == "DELETE", onClick = { confirm = ""; work("All chats deleted") { api.deleteAllChats() } }) { Text("Delete all my chats") }
                OutlinedButton(enabled = confirm == "DELETE", onClick = {
                    scope.launch {
                        runCatching { withContext(Dispatchers.IO) { api.deleteAccount() } }.onSuccess { signOut() }.onFailure { note = it.message ?: "Could not delete" }
                    }
                }) { Text("Delete my account", color = MaterialTheme.colorScheme.error) }
            }
            "Appearance" -> THEMES.forEach { id ->
                Card(Modifier.fillMaxWidth().clickable { onTheme(id); set("theme", id) }) {
                    Row(Modifier.padding(16.dp), Arrangement.spacedBy(12.dp)) {
                        Surface(Modifier.size(22.dp), shape = MaterialTheme.shapes.extraLarge, color = scheme(id).primary) {}
                        Text(id.replaceFirstChar { it.uppercase() } + if (id == theme) "  ✓" else "")
                    }
                }
            }
            "Your JC AI" -> {
                OutlinedTextField(rules, { rules = it.take(1000) }, Modifier.fillMaxWidth(), label = { Text("Custom instructions") }, minLines = 4)
                Button(onClick = { work("Instructions saved") { api.saveSetting("instructions", rules.trim()) } }) { Text("Save instructions") }
                choice("AI mode", "brain", listOf("fast" to "Fast", "smart" to "Smart"), "smart")
                choice("Answer length", "style", listOf("short" to "Short", "detailed" to "Detailed"), "short")
                val learn = if (version >= 0) api.settings.optBoolean("learn", true) else true
                Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) { Text("Learn from my chats"); Switch(learn, { set("learn", it) }) }
                OutlinedButton(onClick = { work("Memory cleared") { api.saveSetting("learned", org.json.JSONArray()); api.saveSetting("memories", org.json.JSONArray()) } }) { Text("Forget what you know about me") }
            }
            "Privacy" -> {
                Text("Your chats and files are stored in your account. To answer you, they are sent to AI services, some of which may use what is sent. Do not share sensitive information.")
                row("Read the privacy page") { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://joecopilot.vercel.app/privacy"))) }
            }
            "About" -> Text("JC AI for Android, version ${BuildConfig.VERSION_NAME} (build ${BuildConfig.VERSION_CODE}).\nAn AI assistant built by Joe.")
        }
        if (note.isNotEmpty()) Text(note, color = MaterialTheme.colorScheme.primary)
    }
}
