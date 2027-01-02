package app.jcai

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Bundle
import android.os.Build
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.ArrowUpward
import androidx.compose.material.icons.outlined.CameraAlt
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.EditNote
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.Language
import androidx.compose.material.icons.outlined.Menu
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Share
import androidx.compose.animation.core.*
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import kotlinx.coroutines.delay
import android.speech.RecognizerIntent
import android.speech.tts.TextToSpeech
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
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
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.automirrored.outlined.VolumeUp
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

class MainActivity : ComponentActivity() {
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.data?.scheme == "app.jcai") { setIntent(intent); recreate() }
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val api = Api(applicationContext)
        val returned = intent?.data?.takeIf { it.scheme == "app.jcai" }?.getQueryParameter("code")
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(arrayOf("android.permission.POST_NOTIFICATIONS"), 1)
        setContent {
            val local = getSharedPreferences("ui", MODE_PRIVATE)
            var theme by remember { mutableStateOf(local.getString("theme", "orbit") ?: "orbit") }
            fun pick(id: String) { theme = id; local.edit().putString("theme", id).apply() }
            MaterialTheme(colorScheme = scheme(theme)) {
                Surface(Modifier.fillMaxSize()) {
                    var signedIn by remember { mutableStateOf(api.signedIn) }
                    var code by remember { mutableStateOf(returned) }
                    LaunchedEffect(code) {
                        code?.let { c -> runCatching { withContext(Dispatchers.IO) { api.finishGoogle(c) } }.onSuccess { signedIn = true }; code = null }
                    }
                    var settings by remember { mutableStateOf(false) }
                    fun out() { api.signOut(); signedIn = false; settings = false }
                    if (signedIn) {
                        LaunchedEffect(Unit) {
                            runCatching { withContext(Dispatchers.IO) { api.user() } }
                            api.settings.optString("theme").takeIf { it in THEMES }?.let { pick(it) }
                        }
                        if (settings) SettingsScreen(api, theme, ::pick, { settings = false }, ::out)
                        else Home(api) { settings = true }
                    } else Login(api) { signedIn = true }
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
                    .onFailure { message = friendly(it) }
                busy = false
            }
        }) { if (busy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp) else Text("Sign in") }
        val here = LocalContext.current
        OutlinedButton(onClick = { here.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(api.googleUrl()))) }, modifier = Modifier.fillMaxWidth()) { Text("Continue with Google") }
        TextButton(enabled = !busy && email.isNotBlank() && password.length >= 6, onClick = {
            busy = true
            message = ""
            scope.launch {
                runCatching { withContext(Dispatchers.IO) { api.signUp(email, password) } }
                    .onSuccess { if (it) done() else message = "Check your email to confirm your account, then sign in." }
                    .onFailure { message = friendly(it) }
                busy = false
            }
        }) { Text("New here? Create account with these details") }
        Text(message, color = MaterialTheme.colorScheme.error)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Home(api: Api, openSettings: () -> Unit) {
    var chats by remember { mutableStateOf(listOf<Chat>()) }
    var chat by remember { mutableStateOf<Chat?>(null) }
    var notes by remember { mutableStateOf(listOf<Note>()) }
    var text by remember { mutableStateOf("") }
    var message by remember { mutableStateOf("") }
    var search by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var web by remember { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    var typing by remember { mutableStateOf("") } // id of the answer being written out
    var shown by remember { mutableStateOf(0) }
    val drawer = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()
    val scroll = rememberLazyListState()
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val voice = remember { mutableStateOf<TextToSpeech?>(null) }
    DisposableEffect(Unit) {
        voice.value = TextToSpeech(context) {}
        onDispose { voice.value?.shutdown() }
    }
    var photo by remember { mutableStateOf(Uri.EMPTY) }

    var dots by remember { mutableStateOf(false) }
    var renaming by remember { mutableStateOf<String?>(null) }
    var deleting by remember { mutableStateOf(false) }
    var readAloud by remember { mutableStateOf(false) }
    fun speak(words: String) { voice.value?.speak(pretty(words).text.take(3900), TextToSpeech.QUEUE_FLUSH, null, "answer") }
    suspend fun <T> io(block: () -> T): T = withContext(Dispatchers.IO) { block() }
    fun work(block: suspend () -> Unit) {
        busy = true
        message = ""
        scope.launch {
            runCatching { block() }.onFailure { message = friendly(it) }
            busy = false
            loading = false
        }
    }
    fun open(next: Chat?) {
        if (busy) return
        chat = next
        notes = emptyList()
        typing = ""
        scope.launch { drawer.close() }
        if (next != null) { loading = true; work { notes = io { api.notes(next.id) } } }
    }
    suspend fun current(title: String): Chat =
        chat ?: io { api.newChat(title) }.also { chat = it; chats = listOf(it) + chats }
    suspend fun answer(id: String, reply: String) {
        val saved = io { api.save(id, Note("ai", reply)) }
        shown = 0
        typing = saved.id
        notes = notes + saved
        if (readAloud) speak(reply)
        val state = android.app.ActivityManager.RunningAppProcessInfo().also { android.app.ActivityManager.getMyMemoryState(it) }
        if (state.importance != android.app.ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND) notifyAnswer(context, reply)
    }
    var files by remember { mutableStateOf(listOf<Uri>()) }
    fun isImage(u: Uri) = context.contentResolver.getType(u)?.startsWith("image/") == true || u == photo
    fun send() {
        val question = text.trim()
        val sending = files
        if ((question.isEmpty() && sending.isEmpty()) || busy) return
        text = ""
        files = emptyList()
        work {
            val c = current(question.ifEmpty { "Files" })
            val images = sending.filter { isImage(it) }
            val pdfs = sending.filter { context.contentResolver.getType(it) == "application/pdf" }
            val jpegs = io { (images.map { shrink(context, it) } + pdfs.flatMap { pdfPages(context, it) }).take(8) }
            val documents = io {
                sending.filterNot { isImage(it) || it in pdfs }.map { u ->
                    val body = documentText(context, u).take(20000)
                    "[File: ${nameOf(context, u)}]\n$body"
                }
            }
            documents.forEach { notes = notes + io { api.save(c.id, Note("screen", it)) } }
            (images + pdfs).forEach { u -> notes = notes + io { api.save(c.id, Note("note", "▣ Image shared · ${nameOf(context, u)}")) } }
            if (question.isNotEmpty()) notes = notes + io { api.save(c.id, Note("note", question)) }
            answer(c.id, io { if (jpegs.isEmpty()) api.ask(notes, web) else api.askImages(jpegs, notes) })
        }
    }
    fun attach(list: List<Uri>) {
        val readable = list.filter { u -> val t = context.contentResolver.getType(u).orEmpty(); isImage(u) || t.startsWith("text/") || t == "application/pdf" || t.endsWith("wordprocessingml.document") }
        if (readable.size < list.size) message = "Only images, PDF, Word (.docx) and text files can be read"
        files = (files + readable).take(8)
    }
    fun ask(prompt: String) { text = prompt; send() }
    fun regenerate(old: Note) {
        val c = chat ?: return
        if (busy) return
        work {
            val before = notes.filter { it.id != old.id }
            val reply = io { api.ask(before, web) }
            io { api.remove("notes", old.id) }
            notes = before
            answer(c.id, reply)
        }
    }
    val gallery = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { attach(it) }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { if (it) files = (files + photo).take(8) }
    val speech = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        r.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.let { text = "$text $it".trim() }
    }

    LaunchedEffect(Unit) { loading = true; work { chats = io { api.chats() } } }
    LaunchedEffect(notes.size, busy) { if (notes.isNotEmpty()) scroll.animateScrollToItem(notes.size - if (busy) 0 else 1) }
    LaunchedEffect(typing) {
        val full = notes.find { it.id == typing }?.content ?: return@LaunchedEffect
        while (shown < full.length) { delay(16); shown += 4; scroll.scrollBy(1000f) }
        typing = ""
    }

    ModalNavigationDrawer(drawerState = drawer, drawerContent = {
        ModalDrawerSheet(drawerContainerColor = MaterialTheme.colorScheme.surfaceContainer) {
            Text("JC AI", Modifier.padding(20.dp), fontSize = 24.sp, fontWeight = FontWeight.Bold)
            OutlinedTextField(search, { search = it }, Modifier.fillMaxWidth().padding(horizontal = 12.dp), singleLine = true,
                placeholder = { Text("Search chats") }, leadingIcon = { Icon(Icons.Outlined.Search, null) }, shape = RoundedCornerShape(16.dp))
            Text("Recents", Modifier.padding(20.dp, 16.dp, 20.dp, 4.dp), color = Color.Gray, fontSize = 13.sp)
            LazyColumn(Modifier.weight(1f).padding(horizontal = 8.dp)) {
                items(chats.filter { it.title.contains(search, true) }, key = { it.id }) { c ->
                    NavigationDrawerItem(label = { Text(c.title, maxLines = 1) }, selected = c.id == chat?.id, onClick = { open(c) })
                }
            }
            Row(Modifier.fillMaxWidth().padding(16.dp), Arrangement.SpaceBetween) {
                OutlinedIconButton(onClick = openSettings) { Icon(Icons.Outlined.Settings, "Settings") }
                FilledIconButton(onClick = { open(null) }) { Icon(Icons.Outlined.EditNote, "New chat") }
            }
        }
    }) {
        renaming?.let { title ->
            AlertDialog({ renaming = null }, { TextButton(onClick = {
                val c = chat ?: return@TextButton
                renaming = null
                if (title.isNotBlank()) work { io { api.rename(c.id, title) }; val next = c.copy(title = title); chat = next; chats = chats.map { if (it.id == c.id) next else it } }
            }) { Text("Save") } }, title = { Text("Rename chat") }, text = { OutlinedTextField(title, { renaming = it }) })
        }
        if (deleting) AlertDialog({ deleting = false }, { TextButton(onClick = {
            deleting = false
            chat?.let { c -> work { io { api.remove("sessions", c.id) }; chats = chats - c; chat = null; notes = emptyList() } }
        }) { Text("Delete") } }, title = { Text("Delete this chat?") }, text = { Text("This cannot be undone.") })
        Box(Modifier.fillMaxSize()) {
            Network()
            Scaffold(
                modifier = Modifier.imePadding(), containerColor = Color.Transparent,
                topBar = {
                    TopAppBar(title = { Text(chat?.title ?: "JC AI", maxLines = 1, fontSize = 18.sp) },
                        colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.Transparent),
                        navigationIcon = { OutlinedIconButton(onClick = { scope.launch { drawer.open() } }) { Icon(Icons.Outlined.Menu, "Menu") } },
                        actions = {
                            OutlinedIconButton(onClick = { open(null) }) { Icon(Icons.Outlined.EditNote, "New chat") }
                            Box {
                                IconButton(onClick = { dots = true }) { Icon(Icons.Outlined.MoreVert, "Chat options") }
                                DropdownMenu(dots, { dots = false }) {
                                    @Composable fun item(label: String, click: () -> Unit) = DropdownMenuItem({ Text(label) }, { dots = false; click() }, enabled = !busy)
                                    item(if (readAloud) "Read answers aloud  ✓" else "Read answers aloud") { readAloud = !readAloud; if (!readAloud) voice.value?.stop() }
                                    if (notes.isNotEmpty()) {
                                        item("Summarise chat") { ask("Summarise this chat briefly.") }
                                        item("Quiz me") { ask("Quiz me with 5 questions on this chat, one at a time.") }
                                        item("Flashcards") { ask("Make flashcards from this chat as a table: question and answer.") }
                                        item("Explain simply") { ask("Explain your last answer in simple words.") }
                                        item("Share chat") {
                                            val all = notes.joinToString("\n\n") { (if (it.kind == "ai") "JC AI: " else "Me: ") + it.content }
                                            context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, all), "Share"))
                                        }
                                    }
                                    chat?.let { c -> item("Rename") { renaming = c.title }; item("Delete chat") { deleting = true } }
                                }
                            }
                        })
                },
                bottomBar = {
                    Column(Modifier.navigationBarsPadding().padding(12.dp)) {
                        if (message.isNotEmpty()) Text(message, color = MaterialTheme.colorScheme.error)
                        Surface(shape = RoundedCornerShape(26.dp), color = MaterialTheme.colorScheme.surfaceContainer, border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
                            Column(Modifier.padding(8.dp)) {
                                files.forEach { u -> InputChip(false, { files = files - u }, { Text(nameOf(context, u).takeLast(24) + "  ✕") }) }
                                TextField(text, { text = it }, Modifier.fillMaxWidth(), placeholder = { Text("Ask JC AI anything") }, maxLines = 5,
                                    colors = TextFieldDefaults.colors(focusedContainerColor = Color.Transparent, unfocusedContainerColor = Color.Transparent,
                                        focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent))
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Box {
                                        OutlinedIconButton(onClick = { menu = true }) { Icon(Icons.Outlined.Add, "Attach") }
                                        DropdownMenu(menu, { menu = false }) {
                                            DropdownMenuItem({ Text("Camera") }, { menu = false; photo = FileProvider.getUriForFile(context, "app.jcai.files", File(context.cacheDir, "photo-${System.currentTimeMillis()}.jpg")); camera.launch(photo) }, leadingIcon = { Icon(Icons.Outlined.CameraAlt, null) })
                                            DropdownMenuItem({ Text("Photos or screenshots") }, { menu = false; gallery.launch("image/*") }, leadingIcon = { Icon(Icons.Outlined.Image, null) })
                                            DropdownMenuItem({ Text("PDF, Word or text file") }, { menu = false; gallery.launch("*/*") })
                                        }
                                    }
                                    Spacer(Modifier.width(8.dp))
                                    FilterChip(web, { web = !web }, { Text("Web") }, leadingIcon = { Icon(Icons.Outlined.Language, null, Modifier.size(18.dp)) })
                                    Spacer(Modifier.weight(1f))
                                    OutlinedIconButton(onClick = {
                                        runCatching { speech.launch(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)) }
                                            .onFailure { message = "Voice typing is not available on this phone" }
                                    }) { Icon(Icons.Outlined.Mic, "Speak") }
                                    FilledIconButton(onClick = { send() }, enabled = (text.isNotBlank() || files.isNotEmpty()) && !busy) { Icon(Icons.Outlined.ArrowUpward, "Send") }
                                }
                            }
                        }
                    }
                }
            ) { space ->
                LazyColumn(Modifier.fillMaxSize().padding(space).padding(horizontal = 16.dp), scroll, verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    if (loading) item { Box(Modifier.fillMaxWidth(), Alignment.Center) { CircularProgressIndicator() } }
                    if (loading) item { Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { repeat(4) { Pulse(Modifier.fillMaxWidth(if (it % 2 == 0) 1f else 0.7f).height(56.dp)) } } }
                    if (notes.isEmpty() && !busy && !loading) item {
                        Column(Modifier.fillParentMaxSize(), Arrangement.Center, Alignment.CenterHorizontally) {
                            Logo(64)
                            Spacer(Modifier.height(16.dp))
                            Text("How can I help?", fontSize = 28.sp, fontWeight = FontWeight.Bold)
                            listOf("Summarise the key points about", "Quiz me on", "Explain in simple words:").forEach { idea -> SuggestionChip({ text = "$idea " }, { Text(idea.trimEnd(':')) }) }
                        }
                    }
                    items(notes, key = { it.id }) { n ->
                        if (n.kind != "ai") Box(Modifier.fillMaxWidth(), Alignment.CenterEnd) {
                            Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surfaceVariant) {
                                SelectionContainer { Text(n.content, Modifier.padding(16.dp, 11.dp)) }
                            }
                        } else Column {
                            Text("JC AI", color = MaterialTheme.colorScheme.secondary, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            val part = if (n.id == typing) n.content.take(shown) else n.content
                            SelectionContainer { Text(pretty(part), lineHeight = 25.sp) }
                            if (n.id != typing) Row {
                                Action(Icons.Outlined.ContentCopy, "Copy") { clipboard.setText(AnnotatedString(n.content)) }
                                Action(Icons.Outlined.Share, "Share") {
                                    context.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, n.content), "Share"))
                                }
                                Action(Icons.AutoMirrored.Outlined.VolumeUp, "Read aloud or stop") {
                                    val v = voice.value
                                    if (v?.isSpeaking == true) v.stop() else v?.speak(pretty(n.content).text.take(3900), TextToSpeech.QUEUE_FLUSH, null, "answer")
                                }
                                if (n == notes.last()) Action(Icons.Outlined.Refresh, "Regenerate") { regenerate(n) }
                            }
                        }
                    }
                    if (busy && !loading) item { Thinking() }
                }
            }
        }
    }
}

@Composable
private fun Action(icon: ImageVector, label: String, click: () -> Unit) =
    IconButton(click) { Icon(icon, label, Modifier.size(19.dp), tint = Color(0xFFA1A6B8)) }

@Composable
private fun Pulse(modifier: Modifier) {
    val x by rememberInfiniteTransition(label = "p").animateFloat(-600f, 1400f, infiniteRepeatable(tween(1300, easing = LinearEasing)), label = "x")
    val shine = Brush.linearGradient(listOf(Color.White.copy(0.06f), Color.White.copy(0.2f), Color.White.copy(0.06f)), Offset(x, 0f), Offset(x + 400f, 200f))
    Box(modifier.background(shine, RoundedCornerShape(16.dp)))
}

@Composable
private fun Thinking() {
    val t by rememberInfiniteTransition(label = "t").animateFloat(0f, 3f, infiniteRepeatable(tween(900, easing = LinearEasing)), label = "d")
    Row(Modifier.padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        repeat(3) { Box(Modifier.padding(end = 5.dp).size(9.dp).background(Color(0xFFA892FF).copy(alpha = if (t.toInt() == it) 1f else 0.3f), CircleShape)) }
        Text("  Thinking...", color = Color(0xFFA1A6B8), fontSize = 13.sp)
    }
}

// the website's faint network pattern
@Composable
private fun Network() {
    val accent = MaterialTheme.colorScheme.primary
    Canvas(Modifier.fillMaxSize()) {
    val r = java.util.Random(5)
    val step = 90.dp.toPx()
    val points = (0..(size.height / step).toInt()).flatMap { y ->
        (0..(size.width / step).toInt()).map { x -> Offset(x * step + r.nextFloat() * step / 2, y * step + r.nextFloat() * step / 2) }
    }
    points.forEachIndexed { i, a ->
        drawCircle(accent.copy(alpha = 0.12f), 2.dp.toPx(), a)
        points.drop(i + 1).filter { (it - a).getDistance() < step * 1.25f }.forEach { drawLine(accent.copy(alpha = 0.07f), a, it) }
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
        val scale = minOf(1f, 1280f / maxOf(info.size.width, info.size.height))
        decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        decoder.setTargetSize(maxOf(1, (info.size.width * scale).toInt()), maxOf(1, (info.size.height * scale).toInt()))
    }
    return ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.JPEG, 75, it) }.toByteArray()
}

private fun friendly(e: Throwable) =
    if (e is java.io.IOException) "Can't reach JC AI. Check your internet, or try mobile data, then try again." else e.message ?: "Something went wrong"

private fun nameOf(context: Context, uri: Uri): String =
    context.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)
        ?.use { if (it.moveToFirst()) it.getString(0) else null } ?: "photo.jpg"

// the first pages of a PDF become pictures, which the AI can read
private fun pdfPages(context: Context, uri: Uri): List<ByteArray> =
    context.contentResolver.openFileDescriptor(uri, "r")!!.use { file ->
        android.graphics.pdf.PdfRenderer(file).use { pdf ->
            (0 until minOf(pdf.pageCount, 8)).map { i ->
                pdf.openPage(i).use { page ->
                    val bitmap = Bitmap.createBitmap(1000, 1000 * page.height / page.width, Bitmap.Config.ARGB_8888)
                    bitmap.eraseColor(android.graphics.Color.WHITE)
                    page.render(bitmap, null, null, android.graphics.pdf.PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                    ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.JPEG, 70, it) }.toByteArray()
                }
            }
        }
    }

private fun documentText(context: Context, uri: Uri): String = context.contentResolver.openInputStream(uri)!!.use { input ->
    if (context.contentResolver.getType(uri)?.endsWith("wordprocessingml.document") != true) input.bufferedReader().readText()
    else java.util.zip.ZipInputStream(input).let { zip ->
        generateSequence { zip.nextEntry }.firstOrNull { it.name == "word/document.xml" } ?: error("That Word file could not be read")
        zip.bufferedReader().readText().replace("</w:p>", "\n").replace(Regex("<[^>]+>"), "").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
    }
}

private fun notifyAnswer(context: Context, answer: String) {
    val manager = context.getSystemService(android.app.NotificationManager::class.java)
    manager.createNotificationChannel(android.app.NotificationChannel("answers", "Answers", android.app.NotificationManager.IMPORTANCE_DEFAULT))
    val open = android.app.PendingIntent.getActivity(context, 0,
        Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), android.app.PendingIntent.FLAG_IMMUTABLE)
    manager.notify(1, android.app.Notification.Builder(context, "answers").setSmallIcon(android.R.drawable.stat_notify_chat)
        .setContentTitle("JC AI has answered").setContentText(answer.take(100)).setContentIntent(open).setAutoCancel(true).build())
}
