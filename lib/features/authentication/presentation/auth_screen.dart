import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/constants/env_config.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_buttons.dart';
import '../../../core/widgets/choppay_logo.dart';
import '../../../data/models/choppay_models.dart';
import '../providers/auth_provider.dart';

/// Screen 5.2 — Authentication Screen
/// Strictly implements Google OAuth ONLY per Master Specification Section 4.
/// No Apple login, no Phone/SMS OTP, no Facebook, no Email/Password bypasses.
class AuthScreen extends ConsumerWidget {
  const AuthScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);

    return Scaffold(
      backgroundColor: ChopPayColors.white,
      appBar: AppBar(
        backgroundColor: ChopPayColors.white,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_rounded),
          onPressed: () {
            if (context.canPop()) {
              context.pop();
            } else {
              context.go('/welcome');
            }
          },
        ),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(24, 12, 24, 24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              // Clean subtle green curved accent matching reference Screen 2 structure
              Container(
                width: double.infinity,
                padding: const EdgeInsets.symmetric(vertical: 28, horizontal: 20),
                decoration: BoxDecoration(
                  color: ChopPayColors.subtleSuccessGreen,
                  borderRadius: BorderRadius.circular(24),
                  border: Border.all(color: ChopPayColors.border),
                ),
                child: Column(
                  children: [
                    const ChopPayLogo(size: 40, showTagline: true),
                    const SizedBox(height: 18),
                    Text(
                      'Welcome to ChopPay',
                      style: Theme.of(context).textTheme.headlineSmall,
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Sign in securely with your Google account to order food, chat with our AI food assistant, pay table QR bills, or manage your restaurant.',
                      textAlign: TextAlign.center,
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 28),
              if (!EnvConfig.isLiveConvexConfigured)
                Container(
                  margin: const EdgeInsets.only(bottom: 18),
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: ChopPayColors.warningSurface,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(
                      color: ChopPayColors.warning.withValues(alpha: 0.3),
                    ),
                  ),
                  child: const Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Icon(
                        Icons.info_outline_rounded,
                        color: ChopPayColors.warning,
                        size: 20,
                      ),
                      SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          'Configure CONVEX_DEPLOYMENT_URL and GOOGLE_WEB_CLIENT_ID via --dart-define to enable live Google OAuth sign-in against Convex.',
                          style: TextStyle(
                            fontSize: 12.5,
                            color: ChopPayColors.warning,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              if (auth.error != null)
                Container(
                  width: double.infinity,
                  margin: const EdgeInsets.only(bottom: 18),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: ChopPayColors.errorSurface,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(
                    auth.error!,
                    style: const TextStyle(
                      color: ChopPayColors.error,
                      fontSize: 13,
                    ),
                  ),
                ),
              GoogleOAuthButton(
                isLoading: auth.isLoading,
                onPressed: () async {
                  final ok = await ref
                      .read(authControllerProvider.notifier)
                      .signInWithGoogle();
                  if (!ok || !context.mounted) return;

                  final updated = ref.read(authControllerProvider);
                  if (updated.needsOnboarding) {
                    context.go('/onboarding');
                  } else {
                    final role = updated.profile?.accountType;
                    if (role == AccountType.admin) {
                      context.go('/admin');
                    } else if (role == AccountType.restaurantOwner ||
                        role == AccountType.business ||
                        role == AccountType.staff) {
                      context.go('/restaurant');
                    } else {
                      context.go('/customer');
                    }
                  }
                },
              ),
              const SizedBox(height: 22),
              const _SecurityAssuranceTile(
                icon: Icons.verified_user_outlined,
                title: 'Google OAuth Only',
                subtitle:
                    'Verified Google identity protects your orders, receipts, and restaurant operations.',
              ),
              const SizedBox(height: 12),
              const _SecurityAssuranceTile(
                icon: Icons.store_mall_directory_outlined,
                title: 'Customers, Restaurant Owners & Businesses',
                subtitle:
                    'New users choose their account type right after signing in with Google.',
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SecurityAssuranceTile extends StatelessWidget {
  const _SecurityAssuranceTile({
    required this.icon,
    required this.title,
    required this.subtitle,
  });

  final IconData icon;
  final String title;
  final String subtitle;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: ChopPayColors.background,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: ChopPayColors.border),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(
              color: ChopPayColors.subtleSuccessGreen,
              borderRadius: BorderRadius.circular(10),
            ),
            child: Icon(icon, color: ChopPayColors.secondaryGreen, size: 20),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: Theme.of(context).textTheme.titleSmall),
                const SizedBox(height: 3),
                Text(subtitle, style: Theme.of(context).textTheme.bodySmall),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
