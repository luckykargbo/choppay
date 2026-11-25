import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../data/models/choppay_models.dart';
import '../../authentication/providers/auth_provider.dart';

/// Screen 5.16 — Customer Account & Profile
class CustomerProfileScreen extends ConsumerWidget {
  const CustomerProfileScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    final profile = auth.profile;

    return Scaffold(
      appBar: AppBar(title: const Text('Account & Settings')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: ChopPayColors.white,
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: ChopPayColors.border),
            ),
            child: Row(
              children: [
                CircleAvatar(
                  radius: 30,
                  backgroundColor: ChopPayColors.subtleSuccessGreen,
                  backgroundImage: profile?.avatarUrl != null
                      ? NetworkImage(profile!.avatarUrl!)
                      : null,
                  child: profile?.avatarUrl == null
                      ? const Icon(Icons.person_rounded,
                          size: 30, color: ChopPayColors.darkGreen)
                      : null,
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        profile?.fullName ?? 'ChopPay User',
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      Text(
                        profile?.email ?? 'Sign in with Google to sync profile',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                      const SizedBox(height: 4),
                      Text(
                        '${auth.selectedCity}, Sierra Leone',
                        style: const TextStyle(
                          fontSize: 12,
                          color: ChopPayColors.secondaryGreen,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          if (profile?.accountType == AccountType.restaurantOwner ||
              profile?.accountType == AccountType.business ||
              profile?.accountType == AccountType.staff)
            _ProfileMenuTile(
              icon: Icons.storefront_rounded,
              title: 'Switch to Restaurant Dashboard',
              subtitle: 'Manage orders, menus, tables & staff',
              onTap: () => context.go('/restaurant'),
            ),
          if (profile?.accountType == AccountType.admin)
            _ProfileMenuTile(
              icon: Icons.admin_panel_settings_outlined,
              title: 'Switch to Administrator Dashboard',
              subtitle: 'Verify restaurants, inspect transactions & audit logs',
              onTap: () => context.go('/admin'),
            ),
          _ProfileMenuTile(
            icon: Icons.location_on_outlined,
            title: 'Saved Delivery Addresses',
            subtitle: 'Manage Freetown, Bo, Kenema & Makeni delivery locations',
            onTap: () => context.push('/addresses'),
          ),
          _ProfileMenuTile(
            icon: Icons.receipt_long_outlined,
            title: 'Payments & Digital Receipts',
            subtitle: 'View verified Monime & test payment receipts',
            onTap: () => context.push('/payments-receipts'),
          ),
          _ProfileMenuTile(
            icon: Icons.favorite_outline_rounded,
            title: 'Favourite Restaurants',
            subtitle: 'Quick access to restaurants you saved',
            onTap: () => context.push('/favourites'),
          ),
          _ProfileMenuTile(
            icon: Icons.notifications_none_rounded,
            title: 'Notifications',
            subtitle: 'Order status updates, payment confirmations & offers',
            onTap: () => context.push('/notifications'),
          ),
          _ProfileMenuTile(
            icon: Icons.qr_code_scanner_rounded,
            title: 'Scan Table QR Code',
            subtitle: 'Pay a physical restaurant bill or order at your table',
            onTap: () => context.push('/qr-scanner'),
          ),
          _ProfileMenuTile(
            icon: Icons.shopping_bag_outlined,
            title: 'Shopping Cart',
            subtitle: 'Review selected meals & checkout',
            onTap: () => context.push('/cart'),
          ),
          const SizedBox(height: 16),
          OutlinedButton.icon(
            onPressed: () async {
              await ref.read(authControllerProvider.notifier).signOut();
              if (context.mounted) context.go('/welcome');
            },
            icon: const Icon(Icons.logout_rounded, color: ChopPayColors.error),
            label: const Text(
              'Sign Out',
              style: TextStyle(color: ChopPayColors.error),
            ),
          ),
        ],
      ),
    );
  }
}

class _ProfileMenuTile extends StatelessWidget {
  const _ProfileMenuTile({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      decoration: BoxDecoration(
        color: ChopPayColors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: ChopPayColors.border),
      ),
      child: ListTile(
        leading: Container(
          width: 40,
          height: 40,
          decoration: BoxDecoration(
            color: ChopPayColors.subtleSuccessGreen,
            borderRadius: BorderRadius.circular(10),
          ),
          child: Icon(icon, color: ChopPayColors.secondaryGreen),
        ),
        title: Text(title, style: Theme.of(context).textTheme.titleSmall),
        subtitle: Text(subtitle, style: Theme.of(context).textTheme.bodySmall),
        trailing: const Icon(Icons.chevron_right_rounded),
        onTap: onTap,
      ),
    );
  }
}
