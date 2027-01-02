plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.android")
  id("org.jetbrains.kotlin.plugin.compose")
}
android {
  namespace = "app.jcai"
  compileSdk = 35
  defaultConfig {
    applicationId = "app.jcai"
    minSdk = 26
    targetSdk = 35
    versionCode = (project.findProperty("buildNumber") as String?)?.toInt() ?: 1
    versionName = "0.1"
    // the public (anon) key, never the service role key
    buildConfigField("String", "SUPABASE_KEY", "\"${System.getenv("SUPABASE_ANON_KEY") ?: ""}\"")
  }
  // sign with the permanent key, wherever the build machine keeps its own
  signingConfigs { getByName("debug") { System.getenv("KEYSTORE_FILE")?.let { storeFile = file(it) } } }
  buildFeatures { compose = true; buildConfig = true }
  compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
  kotlinOptions { jvmTarget = "17" }
}
dependencies {
  implementation(platform("androidx.compose:compose-bom:2024.12.01"))
  implementation("androidx.compose.material3:material3")
  implementation("androidx.compose.material:material-icons-extended")
  implementation("androidx.activity:activity-compose:1.9.3")
}
