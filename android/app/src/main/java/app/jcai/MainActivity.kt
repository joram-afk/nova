package app.jcai

import android.os.Bundle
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
        Text("JC AI", fontSize = 32.sp)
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
                    actions = { IconButton(onClick = { open(null) }) { Icon(Icons.Default.Add, "New chat") } })
            },
            bottomBar = {
                Column(Modifier.navigationBarsPadding().padding(12.dp)) {
                    if (message.isNotEmpty()) Text(message, color = MaterialTheme.colorScheme.error)
                    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                    OutlinedTextField(text, { text = it }, Modifier.fillMaxWidth(), placeholder = { Text("Ask JC AI anything") },
                        maxLines = 5, shape = RoundedCornerShape(24.dp),
                        trailingIcon = { IconButton(onClick = { send() }, enabled = text.isNotBlank() && !busy) { Icon(Icons.AutoMirrored.Filled.Send, "Send") } })
                }
            }
        ) { space ->
            LazyColumn(Modifier.fillMaxSize().padding(space).padding(horizontal = 16.dp), scroll, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                items(notes) { n ->
                    val mine = n.kind != "ai"
                    Box(Modifier.fillMaxWidth(), if (mine) Alignment.CenterEnd else Alignment.CenterStart) {
                        Surface(shape = RoundedCornerShape(20.dp), color = if (mine) MaterialTheme.colorScheme.surfaceVariant else Color.Transparent) {
                            SelectionContainer { Text(n.content, Modifier.padding(if (mine) 14.dp else 0.dp)) }
                        }
                    }
                }
            }
        }
    }
}
