import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_buttons.dart';
import '../../../core/widgets/choppay_logo.dart';

/// Screen 5.1 — Welcome Screen
/// Preserves the approved reference layout (Logo, Sierra Leone food visual,
/// 3 feature pillars: Find Restaurants / Chat & Order / Pay with QR Code,
/// clean bottom actions) redesigned in Sierra Leone's green-and-white identity.
class WelcomeScreen extends StatelessWidget {
  const WelcomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: ChopPayColors.white,
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(24, 24, 24, 16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Center(
                      child: ChopPayLogo(size: 38, showTagline: true),
                    ),
                    const SizedBox(height: 28),
                    RichText(
                      text: TextSpan(
                        style: Theme.of(context).textTheme.displaySmall?.copyWith(
                              fontSize: 30,
                              height: 1.15,
                            ),
                        children: const [
                          TextSpan(text: 'Discover\nGreat Food\nin '),
                          TextSpan(
                            text: 'Sierra Leone',
                            style: TextStyle(color: ChopPayColors.primaryGreen),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 10),
                    Text(
                      'Search, chat, order and pay — all in one app for restaurants across Freetown, Bo, Kenema & Makeni.',
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                            color: ChopPayColors.textSecondary,
                          ),
                    ),
                    const SizedBox(height: 22),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(20),
                      child: Stack(
                        children: [
                          Container(
                            height: 190,
                            width: double.infinity,
                            color: ChopPayColors.subtleSuccessGreen,
                            child: Image.network(
                              'https://images.unsplash.com/photo-1604329760661-e71dc83f8f26?w=900',
                              fit: BoxFit.cover,
                              errorBuilder: (_, __, ___) => const Center(
                                child: Icon(
                                  Icons.dinner_dining_rounded,
                                  size: 64,
                                  color: ChopPayColors.secondaryGreen,
                                ),
                              ),
                            ),
                          ),
                          Positioned(
                            bottom: 12,
                            left: 12,
                            right: 12,
                            child: Align(
                              alignment: Alignment.centerLeft,
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 12,
                                  vertical: 6,
                                ),
                                decoration: BoxDecoration(
                                  color: ChopPayColors.white.withValues(alpha: 0.94),
                                  borderRadius: BorderRadius.circular(20),
                                ),
                                child: const Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Icon(
                                      Icons.verified_rounded,
                                      size: 16,
                                      color: ChopPayColors.primaryGreen,
                                    ),
                                    SizedBox(width: 6),
                                    Flexible(
                                      child: Text(
                                        'Delivery • Pre-Order • Table QR Pay',
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(
                                          fontSize: 12,
                                          fontWeight: FontWeight.w600,
                                          color: ChopPayColors.darkGreen,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 22),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 16,
                      ),
                      decoration: BoxDecoration(
                        color: ChopPayColors.background,
                        borderRadius: BorderRadius.circular(18),
                        border: Border.all(color: ChopPayColors.border),
                      ),
                      child: const Row(
                        mainAxisAlignment: MainAxisAlignment.spaceAround,
                        children: [
                          Expanded(
                            child: _FeaturePillar(
                              icon: Icons.search_rounded,
                              label: 'Find\nRestaurants',
                            ),
                          ),
                          Expanded(
                            child: _FeaturePillar(
                              icon: Icons.chat_bubble_outline_rounded,
                              label: 'Chat &\nOrder',
                            ),
                          ),
                          Expanded(
                            child: _FeaturePillar(
                              icon: Icons.qr_code_scanner_rounded,
                              label: 'Pay with\nQR Code',
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(24, 8, 24, 20),
              child: Column(
                children: [
                  ChopPayPrimaryButton(
                    label: 'Get Started with Google',
                    icon: Icons.arrow_forward_rounded,
                    onPressed: () => context.push('/auth'),
                  ),
                  const SizedBox(height: 10),
                  ChopPayOutlinedButton(
                    label: 'I already have an account',
                    onPressed: () => context.push('/auth'),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _FeaturePillar extends StatelessWidget {
  const _FeaturePillar({required this.icon, required this.label});

  final IconData icon;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 48,
          height: 48,
          decoration: const BoxDecoration(
            color: ChopPayColors.primaryGreen,
            shape: BoxShape.circle,
          ),
          child: Icon(icon, color: ChopPayColors.white, size: 22),
        ),
        const SizedBox(height: 8),
        Text(
          label,
          textAlign: TextAlign.center,
          style: const TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w600,
            color: ChopPayColors.textPrimary,
            height: 1.25,
          ),
        ),
      ],
    );
  }
}
