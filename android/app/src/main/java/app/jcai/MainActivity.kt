package app.jcai

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Bundle
import android.speech.RecognizerIntent
import android.speech.tts.TextToSpeech
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.filled.Create
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Share
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.core.content.FileProvider
import java.io.ByteArrayOutputStream
import java.io.File
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ExitToApp
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private val Theme = darkColorScheme(
    primary = Color(0xFFA892FF), onPrimary = Color(0xFF141022),
    background = Color(0xFF0C0D12), surface = Color(0xFF0C0D12), surfaceVariant = Color(0xFF221F38)
)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val api = Api(applicationContext)
        setContent {
            MaterialTheme(colorScheme = Theme) {
                Surface(Modifier.fillMaxSize()) {
                    var signedIn by remember { mutableStateOf(api.signedIn) }
                    if (signedIn) Home(api) { api.signOut(); signedIn = false } else Login(api) { signedIn = true }
                }
            }
        }
    }
}

@Composable
private fun Login(api: Api, done: () -> Unit) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var message by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    Column(Modifier.fillMaxSize().systemBarsPadding().imePadding().padding(24.dp), Arrangement.Center, Alignment.CenterHorizontally) {
        Logo(72)
        Spacer(Modifier.height(16.dp))
        Text("Welcome to JC AI", fontSize = 26.sp, fontWeight = FontWeight.Bold)
        Text("Sign in to continue", color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(24.dp))
        OutlinedTextField(email, { email = it }, Modifier.fillMaxWidth(), label = { Text("Email") }, singleLine = true)
        OutlinedTextField(password, { password = it }, Modifier.fillMaxWidth(), label = { Text("Password") }, singleLine = true,
            visualTransformation = PasswordVisualTransformation())
        Spacer(Modifier.height(16.dp))
        Button(enabled = !busy && email.isNotBlank() && password.isNotBlank(), modifier = Modifier.fillMaxWidth(), onClick = {
            busy = true
            message = ""
            scope.launch {
                runCatching { withContext(Dispatchers.IO) { api.signIn(email, password) } }
                    .onSuccess { done() }
                    .onFailure { message = it.message ?: "Sign-in failed" }
                busy = false
            }
        }) { Text(if (busy) "Signing you in…" else "Sign in") }
        Text(message, color = MaterialTheme.colorScheme.error)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Home(api: Api, signOut: () -> Unit) {
    var chats by remember { mutableStateOf(listOf<Chat>()) }
    var chat by remember { mutableStateOf<Chat?>(null) }
    var notes by remember { mutableStateOf(listOf<Note>()) }
    var text by remember { mutableStateOf("") }
    var message by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val drawer = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    val scroll = rememberLazyListState()

    val context = LocalContext.current
    val voice = remember { mutableStateOf<TextToSpeech?>(null) }
    DisposableEffect(Unit) {
        voice.value = TextToSpeech(context) {}
        onDispose { voice.value?.shutdown() }
    }
    var menu by remember { mutableStateOf(false) }
    val photo = remember { FileProvider.getUriForFile(context, "app.jcai.files", File(context.cacheDir, "photo.jpg")) }

    fun work(block: suspend () -> Unit) {
        busy = true
        message = ""
        scope.launch {
            runCatching { block() }.onFailure { message = it.message ?: "Something went wrong" }
            busy = false
        }
    }
    fun open(next: Chat?) {
        if (busy) return
        chat = next
        notes = emptyList()
        scope.launch { drawer.close() }
        if (next != null) work { notes = withContext(Dispatchers.IO) { api.notes(next.id) } }
    }
    fun send() {
        val question = text.trim()
        if (question.isEmpty() || busy) return
        work {
            val current = chat ?: withContext(Dispatchers.IO) { api.newChat(question) }.also { chat = it; chats = listOf(it) + chats }
            val mine = Note("note", question)
            withContext(Dispatchers.IO) { api.save(current.id, mine) }
            notes = notes + mine
            text = ""
            val answer = Note("ai", withContext(Dispatchers.IO) { api.ask(notes) })
            withContext(Dispatchers.IO) { api.save(current.id, answer) }
            notes = notes + answer
        }
    }

    fun sendImage(uri: Uri) {
        if (busy) return
        work {
            val jpeg = withContext(Dispatchers.IO) { shrink(context, uri) }
            val current = chat ?: withContext(Dispatchers.IO) { api.newChat("Photo") }.also { chat = it; chats = listOf(it) + chats }
            val mine = Note("note", "▣ Image shared · photo.jpg")
            withContext(Dispatchers.IO) { api.save(current.id, mine) }
            notes = notes + mine
            val answer = Note("ai", withContext(Dispatchers.IO) { api.askImage(jpeg, notes) })
            withContext(Dispatchers.IO) { api.save(current.id, answer) }
            notes = notes + answer
        }
    }
    val gallery = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { it?.let(::sendImage) }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { if (it) sendImage(photo) }
    val speech = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        r.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.let { text = "$text $it".trim() }
    }

    LaunchedEffect(Unit) { work { chats = withContext(Dispatchers.IO) { api.chats() } } }
    LaunchedEffect(notes.size) { if (notes.isNotEmpty()) scroll.animateScrollToItem(notes.size - 1) }

    ModalNavigationDrawer(drawerState = drawer, drawerContent = {
        ModalDrawerSheet {
            Text("JC AI", Modifier.padding(16.dp), fontSize = 24.sp)
            LazyColumn(Modifier.weight(1f)) {
                items(chats, key = { it.id }) { c ->
                    NavigationDrawerItem(label = { Text(c.title, maxLines = 1) }, selected = c.id == chat?.id, onClick = { open(c) })
                }
            }
            Row(Modifier.fillMaxWidth().padding(16.dp), Arrangement.SpaceBetween) {
                IconButton(onClick = signOut) { Icon(Icons.AutoMirrored.Filled.ExitToApp, "Sign out") }
                FilledIconButton(onClick = { open(null) }) { Icon(Icons.Default.Add, "New chat") }
            }
        }
    }) {
        Scaffold(
            modifier = Modifier.imePadding(),
            topBar = {
                TopAppBar(title = { Text(chat?.title ?: "New chat", maxLines = 1) },
                    navigationIcon = { IconButton(onClick = { scope.launch { drawer.open() } }) { Icon(Icons.Default.Menu, "Menu") } },
                    actions = { IconButton(onClick = { open(null) }) { Icon(Icons.Default.Create, "New chat") } })
            },
            bottomBar = {
                Column(Modifier.navigationBarsPadding().padding(12.dp)) {
                    if (message.isNotEmpty()) Text(message, color = MaterialTheme.colorScheme.error)
                    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box {
                            FilledTonalIconButton(onClick = { menu = true }) { Icon(Icons.Default.Add, "Attach") }
                            DropdownMenu(menu, { menu = false }) {
                                DropdownMenuItem({ Text("Camera") }, { menu = false; camera.launch(photo) })
                                DropdownMenuItem({ Text("Photo or screenshot") }, { menu = false; gallery.launch("image/*") })
                            }
                        }
                        Spacer(Modifier.weight(1f))
                        TextButton(onClick = {
                            runCatching { speech.launch(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)) }
                                .onFailure { message = "Voice typing is not available on this phone" }
                        }) { Text("Speak") }
                    }
                    OutlinedTextField(text, { text = it }, Modifier.fillMaxWidth(), placeholder = { Text("Ask JC AI anything") },
                        maxLines = 5, shape = RoundedCornerShape(24.dp),
                        trailingIcon = { IconButton(onClick = { send() }, enabled = text.isNotBlank() && !busy) { Icon(Icons.AutoMirrored.Filled.Send, "Send") } })
                }
            }
        ) { space ->
            LazyColumn(Modifier.fillMaxSize().padding(space).padding(horizontal = 16.dp), scroll, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (notes.isEmpty() && !busy) item {
                    Column(Modifier.fillParentMaxSize(), Arrangement.Center, Alignment.CenterHorizontally) {
                        Logo(64)
                        Spacer(Modifier.height(16.dp))
                        Text("How can I help?", fontSize = 26.sp, fontWeight = FontWeight.Bold)
                        Row(Modifier.horizontalScroll(rememberScrollState()).padding(top = 16.dp), Arrangement.spacedBy(8.dp)) {
                            listOf("Summarise", "Quiz me on", "Explain simply").forEach { idea -> SuggestionChip({ text = "$idea " }, { Text(idea) }) }
                        }
                    }
                }
                items(notes) { n ->
                    val mine = n.kind != "ai"
                    Box(Modifier.fillMaxWidth(), if (mine) Alignment.CenterEnd else Alignment.CenterStart) {
                        Surface(shape = RoundedCornerShape(20.dp), color = if (mine) MaterialTheme.colorScheme.surfaceVariant else Color.Transparent) {
                            Column {
                                SelectionContainer { Text(pretty(n.content), Modifier.padding(if (mine) 14.dp else 0.dp), lineHeight = 24.sp) }
                                if (!mine) Row {
                                    IconButton(onClick = {
                                        context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, n.content), "Share"))
                                    }) { Icon(Icons.Default.Share, "Share") }
                                    IconButton(onClick = {
                                        val v = voice.value
                                        if (v?.isSpeaking == true) v.stop() else v?.speak(pretty(n.content).text.take(3900), TextToSpeech.QUEUE_FLUSH, null, "answer")
                                    }) { Icon(Icons.Default.PlayArrow, "Read aloud or stop") }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Logo(size: Int) {
    Box(Modifier.size(size.dp).background(Brush.linearGradient(listOf(Color(0xFFA892FF), Color(0xFF5B3FD1))), RoundedCornerShape((size / 4).dp)), Alignment.Center) {
        Text("JC", color = Color.White, fontSize = (size / 2.6).sp, fontWeight = FontWeight.Bold)
    }
}

// headings, bullets and **bold** shown properly instead of as symbols
private fun pretty(raw: String) = buildAnnotatedString {
    raw.lines().forEachIndexed { i, line ->
        if (i > 0) append('\n')
        val heading = line.startsWith("#")
        val clean = line.trimStart('#').replace(Regex("^(\\s*)[-*] "), "$1• ")
        clean.split("**").forEachIndexed { k, part ->
            if (heading || k % 2 == 1) withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append(part) } else append(part)
        }
    }
}

// photos are shrunk before sending, so they upload quickly
private fun shrink(context: Context, uri: Uri): ByteArray {
    val bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, uri)) { decoder, info, _ ->
        val scale = minOf(1f, 1600f / maxOf(info.size.width, info.size.height))
        decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        decoder.setTargetSize(maxOf(1, (info.size.width * scale).toInt()), maxOf(1, (info.size.height * scale).toInt()))
    }
    return ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.JPEG, 82, it) }.toByteArray()
}
