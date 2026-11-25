import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'choppay_colors.dart';

/// Complete Material 3 Theme for ChopPay using Inter typography and
/// Sierra Leone's green-and-white visual identity.
class ChopPayTheme {
  ChopPayTheme._();

  static ThemeData lightTheme() {
    final baseTextTheme = GoogleFonts.interTextTheme();

    final colorScheme = const ColorScheme.light(
      primary: ChopPayColors.primaryGreen,
      onPrimary: ChopPayColors.white,
      primaryContainer: ChopPayColors.subtleSuccessGreen,
      onPrimaryContainer: ChopPayColors.darkGreen,
      secondary: ChopPayColors.secondaryGreen,
      onSecondary: ChopPayColors.white,
      secondaryContainer: ChopPayColors.subtleSuccessGreen,
      onSecondaryContainer: ChopPayColors.darkGreen,
      surface: ChopPayColors.white,
      onSurface: ChopPayColors.textPrimary,
      surfaceContainerLowest: ChopPayColors.white,
      surfaceContainerLow: ChopPayColors.background,
      outline: ChopPayColors.border,
      error: ChopPayColors.error,
      onError: ChopPayColors.white,
    );

    return ThemeData(
      useMaterial3: true,
      colorScheme: colorScheme,
      scaffoldBackgroundColor: ChopPayColors.background,
      textTheme: baseTextTheme.copyWith(
        displaySmall: baseTextTheme.displaySmall?.copyWith(
          color: ChopPayColors.textPrimary,
          fontWeight: FontWeight.w800,
          letterSpacing: -0.6,
        ),
        headlineMedium: baseTextTheme.headlineMedium?.copyWith(
          color: ChopPayColors.textPrimary,
          fontWeight: FontWeight.w700,
          letterSpacing: -0.4,
        ),
        headlineSmall: baseTextTheme.headlineSmall?.copyWith(
          color: ChopPayColors.textPrimary,
          fontWeight: FontWeight.w700,
        ),
        titleLarge: baseTextTheme.titleLarge?.copyWith(
          color: ChopPayColors.textPrimary,
          fontWeight: FontWeight.w700,
          fontSize: 19,
        ),
        titleMedium: baseTextTheme.titleMedium?.copyWith(
          color: ChopPayColors.textPrimary,
          fontWeight: FontWeight.w600,
          fontSize: 16,
        ),
        titleSmall: baseTextTheme.titleSmall?.copyWith(
          color: ChopPayColors.textPrimary,
          fontWeight: FontWeight.w600,
          fontSize: 14,
        ),
        bodyLarge: baseTextTheme.bodyLarge?.copyWith(
          color: ChopPayColors.textPrimary,
          fontSize: 15,
          height: 1.45,
        ),
        bodyMedium: baseTextTheme.bodyMedium?.copyWith(
          color: ChopPayColors.textPrimary,
          fontSize: 14,
          height: 1.4,
        ),
        bodySmall: baseTextTheme.bodySmall?.copyWith(
          color: ChopPayColors.textSecondary,
          fontSize: 12.5,
          height: 1.35,
        ),
        labelLarge: baseTextTheme.labelLarge?.copyWith(
          fontWeight: FontWeight.w600,
          fontSize: 14,
        ),
      ),
      appBarTheme: const AppBarTheme(
        backgroundColor: ChopPayColors.white,
        foregroundColor: ChopPayColors.textPrimary,
        elevation: 0,
        scrolledUnderElevation: 0.5,
        centerTitle: false,
        surfaceTintColor: Colors.transparent,
      ),
      cardTheme: CardThemeData(
        color: ChopPayColors.white,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: const BorderSide(color: ChopPayColors.border, width: 1),
        ),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: ChopPayColors.primaryGreen,
          foregroundColor: ChopPayColors.white,
          disabledBackgroundColor: ChopPayColors.border,
          disabledForegroundColor: ChopPayColors.textSecondary,
          elevation: 0,
          minimumSize: const Size(double.infinity, 52),
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
          ),
          textStyle: GoogleFonts.inter(
            fontSize: 15,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: ChopPayColors.darkGreen,
          backgroundColor: ChopPayColors.white,
          minimumSize: const Size(double.infinity, 52),
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
          side: const BorderSide(color: ChopPayColors.border, width: 1.25),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
          ),
          textStyle: GoogleFonts.inter(
            fontSize: 15,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: ChopPayColors.secondaryGreen,
          textStyle: GoogleFonts.inter(
            fontSize: 14,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: ChopPayColors.white,
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        hintStyle: GoogleFonts.inter(
          color: ChopPayColors.textSecondary,
          fontSize: 14,
        ),
        labelStyle: GoogleFonts.inter(
          color: ChopPayColors.textSecondary,
          fontSize: 14,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: ChopPayColors.border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: ChopPayColors.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: ChopPayColors.primaryGreen, width: 1.6),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: ChopPayColors.error),
        ),
      ),
      chipTheme: ChipThemeData(
        backgroundColor: ChopPayColors.white,
        selectedColor: ChopPayColors.subtleSuccessGreen,
        labelStyle: GoogleFonts.inter(
          color: ChopPayColors.textPrimary,
          fontSize: 13,
          fontWeight: FontWeight.w500,
        ),
        secondaryLabelStyle: GoogleFonts.inter(
          color: ChopPayColors.darkGreen,
          fontSize: 13,
          fontWeight: FontWeight.w600,
        ),
        side: const BorderSide(color: ChopPayColors.border),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
        ),
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      ),
      dividerTheme: const DividerThemeData(
        color: ChopPayColors.border,
        thickness: 1,
        space: 1,
      ),
      bottomNavigationBarTheme: const BottomNavigationBarThemeData(
        backgroundColor: ChopPayColors.white,
        selectedItemColor: ChopPayColors.primaryGreen,
        unselectedItemColor: ChopPayColors.textSecondary,
        type: BottomNavigationBarType.fixed,
        elevation: 8,
      ),
      snackBarTheme: SnackBarThemeData(
        backgroundColor: ChopPayColors.darkGreen,
        contentTextStyle: GoogleFonts.inter(
          color: ChopPayColors.white,
          fontSize: 14,
        ),
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
        ),
      ),
    );
  }
}
