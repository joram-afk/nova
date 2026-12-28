import './auth.css'

// Public page at /privacy. Keep it true: update it whenever what NOVA stores or sends changes.
export default function Privacy() {
  return (
    <div className="login">
      <main className="login-card privacy">
        <h1>Privacy</h1>
        <p>Last updated 28 December 2026. This explains what NOVA Copilot keeps and who receives it.</p>

        <h2>What NOVA stores</h2>
        <ul>
          <li>Your email and name. If you use Google sign-in, Google also shares your profile picture.</li>
          <li>Your chats, notes, transcripts and NOVA’s answers.</li>
          <li>Images, screen captures and files you attach, in a private folder for your account.</li>
          <li>Your settings, and facts NOVA learns about you if “Learn from my sessions” is on. You can turn it off in Settings.</li>
          <li>On your device: your sign-in, preferences, unsent text and copies of files.</li>
        </ul>

        <h2>Who receives it</h2>
        <ul>
          <li>Supabase stores accounts, chats and files. Vercel runs the website.</li>
          <li>To answer you, your text, audio, images and file contents are sent to AI services: Google Gemini, and backups that may include Groq, Cerebras, Mistral, OpenRouter or NVIDIA.</li>
          <li>Web searches are sent to services such as Tavily, Google News, Wikipedia or news sites.</li>
          <li>Google handles Google sign-in.</li>
        </ul>

        <h2>Please do not share sensitive information</h2>
        <p>NOVA uses free AI services. Some, including Google’s free tier, may use what is sent to improve their products, and people at those companies may read it. Do not add passwords, ID or bank details, health information or confidential work documents.</p>

        <h2>Deleting your data</h2>
        <p>You can delete a chat from your chat list. In Profile you can delete all chats or your whole account. Copies may remain for a time in the service providers’ backups and logs.</p>

        <h2>Who can use NOVA</h2>
        <p>NOVA is for people aged 18 and over. It can be wrong, so check important answers.</p>

        <h2>Questions</h2>
        <p>Contact the person who invited you to NOVA.</p>
        <a className="login-link" href="/">Back to NOVA</a>
      </main>
    </div>
  )
}
