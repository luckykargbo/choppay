import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../cart/providers/cart_provider.dart';
import '../../ai_assistant/presentation/ai_assistant_screen.dart';
import '../../customer_profile/presentation/customer_profile_screen.dart';
import '../../orders/presentation/orders_screen.dart';
import '../../restaurants/presentation/explore_restaurants_screen.dart';
import 'customer_home_screen.dart';

/// Section 15 — Customer Navigation Shell
/// 5 Bottom Navigation Tabs: Home, Explore, AI Assistant, Orders, Profile
/// Plus a prominent QR Scanning action for physical dine-in bill payments
/// and persistent shopping cart access.
class CustomerShell extends ConsumerStatefulWidget {
  const CustomerShell({super.key, this.initialIndex = 0});

  final int initialIndex;

  @override
  ConsumerState<CustomerShell> createState() => _CustomerShellState();
}

class _CustomerShellState extends ConsumerState<CustomerShell> {
  late int _currentIndex;

  @override
  void initState() {
    super.initState();
    _currentIndex = widget.initialIndex;
  }

  void _goToTab(int idx) => setState(() => _currentIndex = idx);

  @override
  Widget build(BuildContext context) {
    final cartCount = ref.watch(cartProvider).totalItemCount;

    final screens = [
      CustomerHomeScreen(
        onOpenExplore: () => _goToTab(1),
        onOpenAiWithPrompt: (prompt) {
          _goToTab(2);
          ref.read(pendingAiPromptProvider.notifier).state = prompt;
        },
      ),
      const ExploreRestaurantsScreen(),
      const AiAssistantScreen(),
      const OrdersScreen(),
      const CustomerProfileScreen(),
    ];

    // Hide floating QR & Cart buttons on AI Chat (tab 2) so they never block
    // the chat composer/Send button, and hide Scan QR on Profile (tab 4) where
    // Profile already includes a dedicated "Scan Table QR Code" tile.
    final showScanQrFab = _currentIndex != 2 && _currentIndex != 4;
    final showCartFab = cartCount > 0 && _currentIndex != 2;

    return Scaffold(
      body: IndexedStack(index: _currentIndex, children: screens),
      floatingActionButton: (showCartFab || showScanQrFab)
          ? Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (showCartFab) ...[
                  FloatingActionButton.small(
                    heroTag: 'cart_fab',
                    backgroundColor: ChopPayColors.darkGreen,
                    foregroundColor: ChopPayColors.white,
                    onPressed: () => context.push('/cart'),
                    child: Badge(
                      label: Text('$cartCount'),
                      backgroundColor: ChopPayColors.primaryGreen,
                      child: const Icon(Icons.shopping_bag_outlined, size: 20),
                    ),
                  ),
                  if (showScanQrFab) const SizedBox(height: 10),
                ],
                if (showScanQrFab)
                  FloatingActionButton.extended(
                    heroTag: 'qr_scan_fab',
                    backgroundColor: ChopPayColors.primaryGreen,
                    foregroundColor: ChopPayColors.white,
                    elevation: 2,
                    onPressed: () => context.push('/qr-scanner'),
                    icon: const Icon(Icons.qr_code_scanner_rounded),
                    label: const Text(
                      'Scan QR',
                      style: TextStyle(fontWeight: FontWeight.w600),
                    ),
                  ),
              ],
            )
          : null,
      bottomNavigationBar: NavigationBar(
        backgroundColor: ChopPayColors.white,
        indicatorColor: ChopPayColors.subtleSuccessGreen,
        selectedIndex: _currentIndex,
        onDestinationSelected: _goToTab,
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.home_outlined),
            selectedIcon: Icon(Icons.home_rounded, color: ChopPayColors.primaryGreen),
            label: 'Home',
          ),
          NavigationDestination(
            icon: Icon(Icons.explore_outlined),
            selectedIcon: Icon(Icons.explore_rounded, color: ChopPayColors.primaryGreen),
            label: 'Explore',
          ),
          NavigationDestination(
            icon: Icon(Icons.auto_awesome_outlined),
            selectedIcon: Icon(Icons.auto_awesome_rounded, color: ChopPayColors.primaryGreen),
            label: 'AI Chat',
          ),
          NavigationDestination(
            icon: Icon(Icons.receipt_long_outlined),
            selectedIcon: Icon(Icons.receipt_long_rounded, color: ChopPayColors.primaryGreen),
            label: 'Orders',
          ),
          NavigationDestination(
            icon: Icon(Icons.person_outline_rounded),
            selectedIcon: Icon(Icons.person_rounded, color: ChopPayColors.primaryGreen),
            label: 'Profile',
          ),
        ],
      ),
    );
  }
}
