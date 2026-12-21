apply(plugin = "com.android.application")
apply(plugin = "org.jetbrains.kotlin.android")

configure<com.android.build.api.dsl.ApplicationExtension> {
    namespace = "com.kobras1.monitor"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.kobras1.monitor"
        minSdk = 26
        targetSdk = 34
        versionCode = 4
        versionName = "1.4.0"
    }

    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

tasks.withType<org.jetbrains.kotlin.gradle.tasks.KotlinCompile>().configureEach {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

val syncPublicAssets by tasks.registering(Copy::class) {
    from(rootProject.file("../public"))
    into(file("src/main/assets/public"))
}

tasks.named("preBuild") {
    dependsOn(syncPublicAssets)
}
