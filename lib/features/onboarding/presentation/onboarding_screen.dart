import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_buttons.dart';
import '../../../core/widgets/choppay_logo.dart';
import '../../authentication/providers/auth_provider.dart';

/// Screen 5.2 — Role-based Onboarding
/// Supports ONLY publicly selectable account types:
/// 1. Individual Customer
/// 2. Individual Restaurant Owner
/// 3. Registered Company / Business
/// NEVER exposes Administrator selection publicly.
class OnboardingScreen extends ConsumerStatefulWidget {
  const OnboardingScreen({super.key});

  @override
  ConsumerState<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends ConsumerState<OnboardingScreen> {
  final _formKey = GlobalKey<FormState>();
  String _selectedType = 'customer'; // customer | restaurant_owner | business
  bool _acceptedTerms = false;

  late final TextEditingController _nameCtrl;
  final _phoneCtrl = TextEditingController();
  String _city = 'Freetown';

  // Restaurant & Business fields
  final _restaurantNameCtrl = TextEditingController();
  final _restaurantDescCtrl = TextEditingController();
  final _cuisineCtrl = TextEditingController(text: 'Local & Sierra Leonean');
  final _addressCtrl = TextEditingController();
  final _hoursCtrl = TextEditingController(text: 'Mon-Sun 08:00 - 22:00');
  final _legalBusinessCtrl = TextEditingController();
  final _tradingNameCtrl = TextEditingController();
  final _regNumCtrl = TextEditingController();

  bool _supportsDelivery = true;
  bool _supportsDineIn = true;
  bool _supportsPreOrder = true;

  @override
  void initState() {
    super.initState();
    final profile = ref.read(authControllerProvider).profile;
    _nameCtrl = TextEditingController(text: profile?.fullName ?? '');
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _phoneCtrl.dispose();
    _restaurantNameCtrl.dispose();
    _restaurantDescCtrl.dispose();
    _cuisineCtrl.dispose();
    _addressCtrl.dispose();
    _hoursCtrl.dispose();
    _legalBusinessCtrl.dispose();
    _tradingNameCtrl.dispose();
    _regNumCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    if (!_acceptedTerms) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Please accept the ChopPay Terms & Privacy Policy.'),
        ),
      );
      return;
    }

    final district = AppConstants.cityToDistrict[_city] ?? 'Western Area Urban';
    final notifier = ref.read(authControllerProvider.notifier);

    if (_selectedType == 'customer') {
      final ok = await notifier.completeCustomerOnboarding(
        fullName: _nameCtrl.text.trim(),
        phoneNumber: _phoneCtrl.text.trim(),
        defaultCity: _city,
        defaultDistrict: district,
        acceptedTerms: true,
      );
      if (ok && mounted) context.go('/customer');
      return;
    }

    final ok = await notifier.completeRestaurantOnboarding(
      accountKind: _selectedType,
      ownerFullName: _nameCtrl.text.trim(),
      phoneNumber: _phoneCtrl.text.trim(),
      acceptedTerms: true,
      legalBusinessName: _selectedType == 'business' ? _legalBusinessCtrl.text.trim() : null,
      tradingName: _selectedType == 'business' ? _tradingNameCtrl.text.trim() : null,
      registrationNumber: _selectedType == 'business' ? _regNumCtrl.text.trim() : null,
      restaurantName: _restaurantNameCtrl.text.trim(),
      restaurantDescription: _restaurantDescCtrl.text.trim(),
      cuisineLabel: _cuisineCtrl.text.trim(),
      restaurantAddress: _addressCtrl.text.trim(),
      city: _city,
      district: district,
      operatingHours: _hoursCtrl.text.trim(),
      supportsDelivery: _supportsDelivery,
      supportsDineIn: _supportsDineIn,
      supportsPreOrder: _supportsPreOrder,
    );
    if (ok && mounted) context.go('/restaurant');
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Complete Your Profile'),
        actions: [
          TextButton.icon(
            onPressed: auth.isLoading
                ? null
                : () async {
                    await ref.read(authControllerProvider.notifier).signOut();
                    if (context.mounted) context.go('/welcome');
                  },
            icon: const Icon(Icons.logout_rounded, size: 18),
            label: const Text('Switch Account'),
          ),
        ],
      ),
      body: SafeArea(
        child: Form(
          key: _formKey,
          child: ListView(
            padding: const EdgeInsets.all(20),
            children: [
              const ChopPayLogo(size: 30, centered: false),
              const SizedBox(height: 16),
              Text(
                'Choose how you will use ChopPay',
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: 6),
              Text(
                'Select your account type below. Business & restaurant accounts undergo administrator verification before appearing publicly.',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: 16),
              _AccountTypeCard(
                selected: _selectedType == 'customer',
                icon: Icons.person_outline_rounded,
                title: 'Individual Customer',
                subtitle: 'Discover food, chat with AI, order & pay table QR bills.',
                onTap: () => setState(() => _selectedType = 'customer'),
              ),
              const SizedBox(height: 10),
              _AccountTypeCard(
                selected: _selectedType == 'restaurant_owner',
                icon: Icons.storefront_outlined,
                title: 'Individual Restaurant Owner',
                subtitle: 'Operate a restaurant, manage menus, orders, staff & QR tables.',
                onTap: () => setState(() => _selectedType = 'restaurant_owner'),
              ),
              const SizedBox(height: 10),
              _AccountTypeCard(
                selected: _selectedType == 'business',
                icon: Icons.business_center_outlined,
                title: 'Registered Company / Business',
                subtitle: 'Register a legal food business with corporate verification.',
                onTap: () => setState(() => _selectedType = 'business'),
              ),
              const SizedBox(height: 22),
              TextFormField(
                controller: _nameCtrl,
                decoration: InputDecoration(
                  labelText: _selectedType == 'customer'
                      ? 'Full Name'
                      : 'Owner / Representative Full Name',
                  prefixIcon: const Icon(Icons.badge_outlined),
                ),
                validator: (v) =>
                    (v == null || v.trim().length < 2) ? 'Enter your full name' : null,
              ),
              const SizedBox(height: 14),
              TextFormField(
                controller: _phoneCtrl,
                keyboardType: TextInputType.phone,
                decoration: const InputDecoration(
                  labelText: 'Sierra Leone Phone Number (+232 ...)',
                  prefixIcon: Icon(Icons.phone_outlined),
                ),
                validator: (v) {
                  if (_selectedType != 'customer' && (v == null || v.trim().length < 6)) {
                    return 'Business contact phone is required';
                  }
                  return null;
                },
              ),
              const SizedBox(height: 14),
              DropdownButtonFormField<String>(
                initialValue: _city,
                decoration: const InputDecoration(
                  labelText: 'City / Town (Sierra Leone)',
                  prefixIcon: Icon(Icons.location_city_outlined),
                ),
                items: AppConstants.sierraLeoneCities
                    .map((c) => DropdownMenuItem(value: c, child: Text(c)))
                    .toList(),
                onChanged: (v) {
                  if (v != null) setState(() => _city = v);
                },
              ),
              if (_selectedType == 'business') ...[
                const SizedBox(height: 20),
                Text('Company Registration Details',
                    style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _legalBusinessCtrl,
                  decoration: const InputDecoration(labelText: 'Legal Business Name *'),
                  validator: (v) => (v == null || v.trim().isEmpty)
                      ? 'Legal business name is required'
                      : null,
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _tradingNameCtrl,
                  decoration: const InputDecoration(labelText: 'Trading Name'),
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _regNumCtrl,
                  decoration: const InputDecoration(
                    labelText: 'CAC / Business Registration Number (Optional)',
                  ),
                ),
              ],
              if (_selectedType != 'customer') ...[
                const SizedBox(height: 20),
                Text('Restaurant Profile',
                    style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _restaurantNameCtrl,
                  decoration: const InputDecoration(labelText: 'Restaurant Name *'),
                  validator: (v) => (v == null || v.trim().length < 2)
                      ? 'Restaurant name is required'
                      : null,
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _cuisineCtrl,
                  decoration: const InputDecoration(labelText: 'Cuisine Category *'),
                  validator: (v) =>
                      (v == null || v.trim().isEmpty) ? 'Enter cuisine category' : null,
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _restaurantDescCtrl,
                  maxLines: 3,
                  decoration: const InputDecoration(labelText: 'Restaurant Description *'),
                  validator: (v) =>
                      (v == null || v.trim().length < 8) ? 'Enter a brief description' : null,
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _addressCtrl,
                  decoration: const InputDecoration(labelText: 'Street Address & Landmark *'),
                  validator: (v) =>
                      (v == null || v.trim().isEmpty) ? 'Enter restaurant address' : null,
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _hoursCtrl,
                  decoration: const InputDecoration(labelText: 'Operating Hours *'),
                ),
                const SizedBox(height: 12),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  activeThumbColor: ChopPayColors.primaryGreen,
                  title: const Text('Offer Delivery'),
                  value: _supportsDelivery,
                  onChanged: (v) => setState(() => _supportsDelivery = v),
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  activeThumbColor: ChopPayColors.primaryGreen,
                  title: const Text('Offer Dine-In & Table QR Payments'),
                  value: _supportsDineIn,
                  onChanged: (v) => setState(() => _supportsDineIn = v),
                ),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  activeThumbColor: ChopPayColors.primaryGreen,
                  title: const Text('Accept Scheduled Pre-Orders'),
                  value: _supportsPreOrder,
                  onChanged: (v) => setState(() => _supportsPreOrder = v),
                ),
              ],
              const SizedBox(height: 16),
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                activeColor: ChopPayColors.primaryGreen,
                controlAffinity: ListTileControlAffinity.leading,
                value: _acceptedTerms,
                onChanged: (v) => setState(() => _acceptedTerms = v ?? false),
                title: const Text(
                  'I agree to the ChopPay Terms of Service and Privacy Policy.',
                  style: TextStyle(fontSize: 13),
                ),
              ),
              if (auth.error != null) ...[
                const SizedBox(height: 8),
                Text(
                  auth.error!,
                  style: const TextStyle(color: ChopPayColors.error, fontSize: 13),
                ),
              ],
              const SizedBox(height: 18),
              ChopPayPrimaryButton(
                label: 'Finish Setup',
                isLoading: auth.isLoading,
                onPressed: _submit,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _AccountTypeCard extends StatelessWidget {
  const _AccountTypeCard({
    required this.selected,
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
  });

  final bool selected;
  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: selected ? ChopPayColors.subtleSuccessGreen : ChopPayColors.white,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(
            color: selected ? ChopPayColors.primaryGreen : ChopPayColors.border,
            width: selected ? 1.6 : 1,
          ),
        ),
        child: Row(
          children: [
            Container(
              width: 42,
              height: 42,
              decoration: BoxDecoration(
                color: selected ? ChopPayColors.primaryGreen : ChopPayColors.background,
                borderRadius: BorderRadius.circular(11),
              ),
              child: Icon(
                icon,
                color: selected ? ChopPayColors.white : ChopPayColors.secondaryGreen,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, style: Theme.of(context).textTheme.titleSmall),
                  const SizedBox(height: 2),
                  Text(subtitle, style: Theme.of(context).textTheme.bodySmall),
                ],
              ),
            ),
            Icon(
              selected ? Icons.radio_button_checked : Icons.radio_button_off,
              color: selected ? ChopPayColors.primaryGreen : ChopPayColors.textSecondary,
            ),
          ],
        ),
      ),
    );
  }
}
