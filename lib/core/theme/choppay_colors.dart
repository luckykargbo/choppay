import 'package:flutter/material.dart';

/// Official ChopPay Sierra Leone Green-and-White Design Tokens.
/// Strictly reflects the national green & white palette — no unnecessary colours.
class ChopPayColors {
  ChopPayColors._();

  // Brand Greens
  static const Color primaryGreen = Color(0xFF1EB53A);
  static const Color secondaryGreen = Color(0xFF008751);
  static const Color darkGreen = Color(0xFF086B32);
  static const Color subtleSuccessGreen = Color(0xFFEAF6ED);

  // Neutrals
  static const Color white = Color(0xFFFFFFFF);
  static const Color background = Color(0xFFF7FAF7);
  static const Color border = Color(0xFFE5EDE6);
  static const Color textPrimary = Color(0xFF17221B);
  static const Color textSecondary = Color(0xFF68746B);

  // Semantic functional colours (restrained usage for errors/warnings only)
  static const Color error = Color(0xFFC62828);
  static const Color errorSurface = Color(0xFFFDECEC);
  static const Color warning = Color(0xFFB26A00);
  static const Color warningSurface = Color(0xFFFFF6E5);
  static const Color ratingStar = Color(0xFFE59A00);
}
