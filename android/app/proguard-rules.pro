# Keep Google ML Kit Barcode Scanning & Barhopper native bridges intact under R8
-keep class com.google.mlkit.** { *; }
-keep class com.google.android.gms.internal.mlkit_vision_barcode.** { *; }
-keep class com.google.android.libraries.barhopper.** { *; }
-keep class com.google.photos.** { *; }

# Keep AndroidX CameraX lifecycle & camera2 implementations intact
-keep class androidx.camera.** { *; }
-dontwarn androidx.camera.**

# Keep Google Sign-In OIDC classes intact
-keep class com.google.android.gms.auth.** { *; }
-keep class com.google.android.gms.common.** { *; }
