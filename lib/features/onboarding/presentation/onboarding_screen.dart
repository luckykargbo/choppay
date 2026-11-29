import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:uuid/uuid.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/services/media_upload_service.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_buttons.dart';
import '../../../core/widgets/choppay_logo.dart';
import '../../../data/repositories/choppay_repository.dart';
import '../../authentication/providers/auth_provider.dart';

/// Screen 5.2 — Role-based Onboarding (Simplified 2-Choice Flow)
/// Supports ONLY publicly selectable paths:
/// 1. Customer
/// 2. Restaurant / Food Business (with optional corporate details, business
///    document upload for Admin/Support verification, and live Mobile Money
///    registration fee payment when configured by Finance / Super Admin).
/// NEVER exposes Administrator selection publicly.
class OnboardingScreen extends ConsumerStatefulWidget {
  const OnboardingScreen({super.key});

  @override
  ConsumerState<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends ConsumerState<OnboardingScreen> {
  final _formKey = GlobalKey<FormState>();
  String _selectedType = 'customer'; // customer | restaurant_owner
  bool _isRegisteredCompany = false;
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

  // Business verification document upload
  String? _documentStorageId;
  bool _uploadingDoc = false;

  // Live admin-configured Business Registration Fee + Mobile Money payment
  int _regFeeMinor = 0;
  bool _loadingFee = false;
  String _paymentChannel = 'orange_money';
  bool _payingFee = false;
  String? _registrationPaymentRef;
  String? _paymentInstruction;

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

  Future<void> _loadRegistrationFee() async {
    if (_loadingFee) return;
    setState(() => _loadingFee = true);
    try {
      final res =
          await ref.read(chopPayRepositoryProvider).getBusinessRegistrationFee();
      if (!mounted) return;
      setState(() {
        _regFeeMinor = (res['businessRegistrationFeeMinor'] as num?)?.toInt() ?? 0;
      });
    } catch (_) {
      // Keep default free fallback if offline during tests
    } finally {
      if (mounted) setState(() => _loadingFee = false);
    }
  }

  Future<void> _pickAndUploadDocument(ImageSource source) async {
    if (_uploadingDoc) return;
    setState(() => _uploadingDoc = true);
    try {
      final storageId = await ref
          .read(mediaUploadServiceProvider)
          .pickAndUploadImage(source: source);
      if (!mounted) return;
      if (storageId != null) {
        setState(() => _documentStorageId = storageId);
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Business verification document uploaded securely!'),
          ),
        );
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Document upload failed: $e')),
      );
    } finally {
      if (mounted) setState(() => _uploadingDoc = false);
    }
  }

  Future<void> _initiateRegistrationFeePayment() async {
    final name = _restaurantNameCtrl.text.trim();
    if (name.length < 2) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Enter your restaurant or business name first.'),
        ),
      );
      return;
    }
    if (_paymentChannel != 'monime_checkout' && _phoneCtrl.text.trim().length < 6) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Enter your Sierra Leone mobile money phone number first.'),
        ),
      );
      return;
    }
    setState(() => _payingFee = true);
    try {
      final res = await ref
          .read(chopPayRepositoryProvider)
          .initiateBusinessRegistrationPayment(
            businessName: name,
            paymentChannel: _paymentChannel,
            customerPhoneNumber: _phoneCtrl.text.trim(),
            idempotencyKey: const Uuid().v4(),
          );
      if (!mounted) return;
      final refCode = res['transactionReference']?.toString();
      final ussd = res['ussdCode']?.toString();
      final payCode = res['paymentCode']?.toString();
      final checkoutUrl = res['checkoutUrl']?.toString();

      setState(() {
        _registrationPaymentRef = refCode;
        if (ussd != null && ussd.isNotEmpty) {
          _paymentInstruction = 'Dial $ussd on your phone to complete payment (Ref: ${refCode ?? ''}).';
        } else if (payCode != null && payCode.isNotEmpty) {
          _paymentInstruction = 'Payment code: $payCode (Ref: ${refCode ?? ''}).';
        } else if (checkoutUrl != null && checkoutUrl.isNotEmpty) {
          _paymentInstruction = 'Monime Checkout opened (Ref: ${refCode ?? ''}).';
        }
      });

      if (checkoutUrl != null && checkoutUrl.isNotEmpty) {
        final uri = Uri.tryParse(checkoutUrl);
        if (uri != null) {
          await launchUrl(uri, mode: LaunchMode.externalApplication);
        }
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Could not start payment: $e')),
      );
    } finally {
      if (mounted) setState(() => _payingFee = false);
    }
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

    final accountKind = _isRegisteredCompany ? 'business' : 'restaurant_owner';
    final ok = await notifier.completeRestaurantOnboarding(
      accountKind: accountKind,
      ownerFullName: _nameCtrl.text.trim(),
      phoneNumber: _phoneCtrl.text.trim(),
      acceptedTerms: true,
      legalBusinessName: _isRegisteredCompany ? _legalBusinessCtrl.text.trim() : null,
      tradingName: _isRegisteredCompany ? _tradingNameCtrl.text.trim() : null,
      registrationNumber: _isRegisteredCompany ? _regNumCtrl.text.trim() : null,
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
      verificationDocumentStorageId: _documentStorageId,
      registrationPaymentReference: _registrationPaymentRef,
    );
    if (ok && mounted) context.go('/restaurant');
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final isMerchant = _selectedType != 'customer';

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
                'Select your role below. Restaurant & food business accounts are verified by ChopPay Support before appearing publicly.',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: 16),
              _AccountTypeCard(
                selected: !isMerchant,
                icon: Icons.person_outline_rounded,
                title: 'Customer',
                subtitle: 'Order food, chat with ChopPay AI & pay table QR bills.',
                onTap: () => setState(() => _selectedType = 'customer'),
              ),
              const SizedBox(height: 10),
              _AccountTypeCard(
                selected: isMerchant,
                icon: Icons.storefront_outlined,
                title: 'Restaurant / Food Business',
                subtitle:
                    'Register your restaurant, kitchen, or food company to sell on ChopPay.',
                onTap: () {
                  setState(() => _selectedType = 'restaurant_owner');
                  _loadRegistrationFee();
                },
              ),
              const SizedBox(height: 22),
              TextFormField(
                controller: _nameCtrl,
                decoration: InputDecoration(
                  labelText: !isMerchant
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
                  if (isMerchant && (v == null || v.trim().length < 6)) {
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
              if (isMerchant) ...[
                const SizedBox(height: 20),
                Text('Restaurant / Business Profile',
                    style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _restaurantNameCtrl,
                  decoration: const InputDecoration(labelText: 'Restaurant / Business Name *'),
                  validator: (v) => (v == null || v.trim().length < 2)
                      ? 'Restaurant or business name is required'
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
                  decoration: const InputDecoration(labelText: 'Business Description *'),
                  validator: (v) =>
                      (v == null || v.trim().length < 8) ? 'Enter a brief description' : null,
                ),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _addressCtrl,
                  decoration: const InputDecoration(labelText: 'Street Address & Landmark *'),
                  validator: (v) =>
                      (v == null || v.trim().isEmpty) ? 'Enter business address' : null,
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
                  title: const Text('Formally Registered Company? (Optional)'),
                  subtitle: const Text('Add legal business name & CAC/OARG registration number'),
                  value: _isRegisteredCompany,
                  onChanged: (v) => setState(() => _isRegisteredCompany = v),
                ),
                if (_isRegisteredCompany) ...[
                  const SizedBox(height: 8),
                  TextFormField(
                    controller: _legalBusinessCtrl,
                    decoration: const InputDecoration(labelText: 'Legal Business Name *'),
                    validator: (v) => (_isRegisteredCompany && (v == null || v.trim().isEmpty))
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
                      labelText: 'CAC / OARG Business Registration Number',
                    ),
                  ),
                ],
                const SizedBox(height: 16),
                // Business Verification Document Upload Card
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: _documentStorageId != null
                        ? ChopPayColors.subtleSuccessGreen
                        : ChopPayColors.white,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(
                      color: _documentStorageId != null
                          ? ChopPayColors.primaryGreen
                          : ChopPayColors.border,
                    ),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Icon(
                            _documentStorageId != null
                                ? Icons.verified_rounded
                                : Icons.upload_file_rounded,
                            color: ChopPayColors.primaryGreen,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              _documentStorageId != null
                                  ? 'Business Document Uploaded'
                                  : 'Upload Business Document / ID',
                              style: Theme.of(context).textTheme.titleSmall,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Upload a clear photo of your business registration certificate, license, or owner ID for ChopPay Support verification.',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                      const SizedBox(height: 10),
                      Row(
                        children: [
                          Expanded(
                            child: OutlinedButton.icon(
                              onPressed: _uploadingDoc
                                  ? null
                                  : () => _pickAndUploadDocument(ImageSource.camera),
                              icon: const Icon(Icons.camera_alt_outlined, size: 18),
                              label: Text(_uploadingDoc ? 'Uploading...' : 'Take Photo'),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: OutlinedButton.icon(
                              onPressed: _uploadingDoc
                                  ? null
                                  : () => _pickAndUploadDocument(ImageSource.gallery),
                              icon: const Icon(Icons.photo_library_outlined, size: 18),
                              label: const Text('Gallery'),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                // Live Business Registration Fee & Mobile Money Card
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: ChopPayColors.white,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: ChopPayColors.border),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            'Business Registration Fee',
                            style: Theme.of(context).textTheme.titleSmall,
                          ),
                          Text(
                            _loadingFee
                                ? 'Checking...'
                                : (_regFeeMinor <= 0
                                    ? 'Free (NLe 0.00)'
                                    : AppConstants.formatMoney(_regFeeMinor)),
                            style: const TextStyle(
                              fontWeight: FontWeight.w800,
                              color: ChopPayColors.primaryGreen,
                            ),
                          ),
                        ],
                      ),
                      if (_regFeeMinor > 0) ...[
                        const SizedBox(height: 8),
                        Text(
                          'Pay your registration fee using Sierra Leone Mobile Money:',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        const SizedBox(height: 8),
                        DropdownButtonFormField<String>(
                          initialValue: _paymentChannel,
                          decoration: const InputDecoration(
                            labelText: 'Mobile Money Channel',
                            isDense: true,
                          ),
                          items: const [
                            DropdownMenuItem(
                              value: 'orange_money',
                              child: Text('Orange Money SL (m17)'),
                            ),
                            DropdownMenuItem(
                              value: 'afrimoney',
                              child: Text('AfriMoney / Africell (m18)'),
                            ),
                            DropdownMenuItem(
                              value: 'q_money',
                              child: Text('Q Money SL (m13)'),
                            ),
                            DropdownMenuItem(
                              value: 'monime_checkout',
                              child: Text('Monime Hosted Checkout'),
                            ),
                          ],
                          onChanged: (v) {
                            if (v != null) setState(() => _paymentChannel = v);
                          },
                        ),
                        const SizedBox(height: 10),
                        SizedBox(
                          width: double.infinity,
                          child: ElevatedButton.icon(
                            onPressed: _payingFee ? null : _initiateRegistrationFeePayment,
                            icon: const Icon(Icons.payments_outlined, size: 18),
                            label: Text(
                              _payingFee
                                  ? 'Starting Mobile Money Payment...'
                                  : 'Pay ${AppConstants.formatMoney(_regFeeMinor)} via Mobile Money',
                            ),
                          ),
                        ),
                        if (_paymentInstruction != null) ...[
                          const SizedBox(height: 8),
                          Text(
                            _paymentInstruction!,
                            style: const TextStyle(
                              color: ChopPayColors.primaryGreen,
                              fontWeight: FontWeight.w600,
                              fontSize: 12.5,
                            ),
                          ),
                        ],
                      ],
                    ],
                  ),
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
