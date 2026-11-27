import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/services/media_upload_service.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../data/models/choppay_models.dart';
import '../../../data/repositories/choppay_repository.dart';
import '../../authentication/providers/auth_provider.dart';

/// Screen 5.16 — Customer Account & Profile
/// Supports profile picture upload to Convex Cloud Storage, profile updates
/// (`profiles:updateProfile`), and employee invitation redemption synced with Convex.
class CustomerProfileScreen extends ConsumerStatefulWidget {
  const CustomerProfileScreen({super.key});

  @override
  ConsumerState<CustomerProfileScreen> createState() =>
      _CustomerProfileScreenState();
}

class _CustomerProfileScreenState extends ConsumerState<CustomerProfileScreen> {
  bool _uploadingAvatar = false;

  Future<void> _pickAndUploadAvatar(ImageSource source) async {
    if (_uploadingAvatar) return;
    setState(() => _uploadingAvatar = true);
    try {
      final storageId = await ref
          .read(mediaUploadServiceProvider)
          .pickAndUploadImage(source: source);
      if (storageId == null || !mounted) return;
      await ref
          .read(chopPayRepositoryProvider)
          .updateProfile(avatarStorageId: storageId);
      await ref.read(authControllerProvider.notifier).refreshProfileBundle();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Profile picture updated!')),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not update photo: $e')),
      );
    } finally {
      if (mounted) setState(() => _uploadingAvatar = false);
    }
  }

  Future<void> _removeAvatar() async {
    if (_uploadingAvatar) return;
    setState(() => _uploadingAvatar = true);
    try {
      await ref.read(chopPayRepositoryProvider).updateProfile(removeAvatar: true);
      await ref.read(authControllerProvider.notifier).refreshProfileBundle();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Profile picture removed.')),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not remove photo: $e')),
      );
    } finally {
      if (mounted) setState(() => _uploadingAvatar = false);
    }
  }

  Future<void> _openAvatarSheet(UserProfile? profile) async {
    if (profile == null) {
      context.push('/auth');
      return;
    }
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: ChopPayColors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 8),
                child: Align(
                  alignment: Alignment.centerLeft,
                  child: Text(
                    'Update Profile Picture',
                    style: Theme.of(ctx).textTheme.titleMedium,
                  ),
                ),
              ),
              ListTile(
                leading: const Icon(Icons.photo_camera_outlined,
                    color: ChopPayColors.secondaryGreen),
                title: const Text('Take a Photo'),
                subtitle: const Text('Use your phone camera'),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickAndUploadAvatar(ImageSource.camera);
                },
              ),
              ListTile(
                leading: const Icon(Icons.photo_library_outlined,
                    color: ChopPayColors.secondaryGreen),
                title: const Text('Choose from Gallery'),
                subtitle: const Text('Select a photo from your device'),
                onTap: () {
                  Navigator.pop(ctx);
                  _pickAndUploadAvatar(ImageSource.gallery);
                },
              ),
              if (profile.avatarUrl != null && profile.avatarUrl!.isNotEmpty)
                ListTile(
                  leading: const Icon(Icons.delete_outline_rounded,
                      color: ChopPayColors.error),
                  title: const Text(
                    'Remove Current Photo',
                    style: TextStyle(color: ChopPayColors.error),
                  ),
                  onTap: () {
                    Navigator.pop(ctx);
                    _removeAvatar();
                  },
                ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _openEditProfileDialog(
    BuildContext context,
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

  Future<void> _openAcceptInviteDialog(BuildContext context) async {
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
  Widget build(BuildContext context) {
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
              onPressed: () => _openEditProfileDialog(context, profile),
            ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 36),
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
                GestureDetector(
                  onTap: _uploadingAvatar ? null : () => _openAvatarSheet(profile),
                  child: Stack(
                    children: [
                      CircleAvatar(
                        radius: 32,
                        backgroundColor: ChopPayColors.subtleSuccessGreen,
                        backgroundImage:
                            profile?.avatarUrl != null && profile!.avatarUrl!.isNotEmpty
                                ? NetworkImage(profile.avatarUrl!)
                                : null,
                        child: _uploadingAvatar
                            ? const SizedBox(
                                width: 22,
                                height: 22,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2.5,
                                  color: ChopPayColors.primaryGreen,
                                ),
                              )
                            : (profile?.avatarUrl == null ||
                                    profile!.avatarUrl!.isEmpty)
                                ? const Icon(Icons.person_rounded,
                                    size: 32, color: ChopPayColors.darkGreen)
                                : null,
                      ),
                      Positioned(
                        right: 0,
                        bottom: 0,
                        child: Container(
                          width: 24,
                          height: 24,
                          decoration: BoxDecoration(
                            color: ChopPayColors.primaryGreen,
                            shape: BoxShape.circle,
                            border: Border.all(color: ChopPayColors.white, width: 2),
                          ),
                          child: const Icon(
                            Icons.camera_alt_rounded,
                            size: 13,
                            color: ChopPayColors.white,
                          ),
                        ),
                      ),
                    ],
                  ),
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
                        '${auth.selectedCity}, Sierra Leone • Tap photo to update',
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
          if (profile != null) ...[
            _ProfileMenuTile(
              icon: Icons.add_a_photo_outlined,
              title: 'Change Profile Picture',
              subtitle: 'Take a photo or choose from your phone gallery',
              onTap: () => _openAvatarSheet(profile),
            ),
            _ProfileMenuTile(
              icon: Icons.person_outline_rounded,
              title: 'Edit Profile Details',
              subtitle: 'Update name, +232 mobile number & default city',
              onTap: () => _openEditProfileDialog(context, profile),
            ),
            _ProfileMenuTile(
              icon: Icons.badge_outlined,
              title: 'Accept Restaurant Staff Invite',
              subtitle: 'Enter an employee invitation token to join a team',
              onTap: () => _openAcceptInviteDialog(context),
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
