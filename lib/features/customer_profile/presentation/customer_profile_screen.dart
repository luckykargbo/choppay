import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../data/models/choppay_models.dart';
import '../../../data/repositories/choppay_repository.dart';
import '../../authentication/providers/auth_provider.dart';

/// Screen 5.16 — Customer Account & Profile
/// Supports profile updates (profiles:updateProfile) and employee invitation
/// redemption (staff:acceptEmployeeInvitation) synced with Convex Cloud.
class CustomerProfileScreen extends ConsumerWidget {
  const CustomerProfileScreen({super.key});

  Future<void> _openEditProfileDialog(
    BuildContext context,
    WidgetRef ref,
    UserProfile profile,
  ) async {
    final nameCtrl = TextEditingController(text: profile.fullName);
    final phoneCtrl = TextEditingController(text: profile.phoneNumber ?? '');
    String city = AppConstants.sierraLeoneCities.contains(profile.defaultCity)
        ? profile.defaultCity
        : AppConstants.sierraLeoneCities.first;

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (dCtx, setModalState) => AlertDialog(
          title: const Text('Edit Profile'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: nameCtrl,
                  decoration: const InputDecoration(labelText: 'Full Name *'),
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: phoneCtrl,
                  keyboardType: TextInputType.phone,
                  decoration: const InputDecoration(
                    labelText: 'Sierra Leone Phone (+232)',
                    hintText: '+232 76 123 456',
                  ),
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  initialValue: city,
                  decoration: const InputDecoration(labelText: 'Default City'),
                  items: AppConstants.sierraLeoneCities
                      .map((c) => DropdownMenuItem(value: c, child: Text(c)))
                      .toList(),
                  onChanged: (v) {
                    if (v != null) setModalState(() => city = v);
                  },
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              onPressed: () async {
                if (nameCtrl.text.trim().isEmpty) return;
                try {
                  final district = AppConstants.cityToDistrict[city] ??
                      'Western Area Urban';
                  await ref.read(chopPayRepositoryProvider).updateProfile(
                        fullName: nameCtrl.text.trim(),
                        phoneNumber: phoneCtrl.text.trim(),
                        defaultCity: city,
                        defaultDistrict: district,
                      );
                  await ref
                      .read(authControllerProvider.notifier)
                      .refreshProfileBundle();
                  if (!ctx.mounted) return;
                  Navigator.pop(ctx);
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(content: Text('Profile updated')),
                    );
                  }
                } catch (e) {
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(content: Text(e.toString())),
                    );
                  }
                }
              },
              child: const Text('Save'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _openAcceptInviteDialog(
    BuildContext context,
    WidgetRef ref,
  ) async {
    final tokenCtrl = TextEditingController();
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Accept Staff Invitation'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Paste the invitation token emailed by your restaurant manager (your Google email must match the invited address).',
              style: Theme.of(ctx).textTheme.bodySmall,
            ),
            const SizedBox(height: 12),
            TextField(
              controller: tokenCtrl,
              decoration: const InputDecoration(
                labelText: 'Invitation Token *',
                hintText: 'choppay_inv_...',
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            onPressed: () async {
              final token = tokenCtrl.text.trim();
              if (token.isEmpty) return;
              try {
                await ref
                    .read(chopPayRepositoryProvider)
                    .acceptEmployeeInvitation(token);
                await ref
                    .read(authControllerProvider.notifier)
                    .refreshProfileBundle();
                if (!ctx.mounted) return;
                Navigator.pop(ctx);
                if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(
                      content: Text(
                        'Invitation accepted! Opening Restaurant Dashboard...',
                      ),
                    ),
                  );
                  context.go('/restaurant');
                }
              } catch (e) {
                if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: Text(e.toString())),
                  );
                }
              }
            },
            child: const Text('Join Restaurant'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    final profile = auth.profile;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Account & Settings'),
        actions: [
          if (profile != null)
            IconButton(
              tooltip: 'Edit Profile',
              icon: const Icon(Icons.edit_outlined),
              onPressed: () => _openEditProfileDialog(context, ref, profile),
            ),
        ],
      ),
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
          if (profile != null) ...[
            _ProfileMenuTile(
              icon: Icons.person_outline_rounded,
              title: 'Edit Profile Details',
              subtitle: 'Update name, +232 mobile number & default city',
              onTap: () => _openEditProfileDialog(context, ref, profile),
            ),
            _ProfileMenuTile(
              icon: Icons.badge_outlined,
              title: 'Accept Restaurant Staff Invite',
              subtitle: 'Enter an employee invitation token to join a team',
              onTap: () => _openAcceptInviteDialog(context, ref),
            ),
          ],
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
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Material(
        color: ChopPayColors.white,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: const BorderSide(color: ChopPayColors.border),
        ),
        clipBehavior: Clip.antiAlias,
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
      ),
    );
  }
}
