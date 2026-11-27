import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../features/admin_dashboard/presentation/admin_shell.dart';
import '../../features/authentication/presentation/auth_screen.dart';
import '../../features/authentication/presentation/welcome_screen.dart';
import '../../features/authentication/providers/auth_provider.dart';
import '../../features/cart/presentation/cart_screen.dart';
import '../../features/checkout/presentation/checkout_screen.dart';
import '../../features/customer_home/presentation/customer_shell.dart';
import '../../features/customer_profile/presentation/customer_subscreens.dart';
import '../../features/onboarding/presentation/onboarding_screen.dart';
import '../../features/orders/presentation/order_tracking_screen.dart';
import '../../features/payments/presentation/payment_screen.dart';
import '../../features/qr_scanner/presentation/qr_scanner_screen.dart';
import '../../features/restaurant_dashboard/presentation/restaurant_shell.dart';
import '../../features/restaurant_dashboard/presentation/staff_table_order_screen.dart';
import '../../features/restaurants/presentation/restaurant_detail_screen.dart';
import '../../features/table_sessions/presentation/table_session_screen.dart';
import '../../data/models/choppay_models.dart';

/// Maps a verified user's account type to their default landing shell.
String homeRouteForRole(AccountType? role) {
  if (role == AccountType.admin) return '/admin';
  if (role == AccountType.restaurantOwner ||
      role == AccountType.business ||
      role == AccountType.staff) {
    return '/restaurant';
  }
  return '/customer';
}

/// Bridges Riverpod auth state transitions into GoRouter's `refreshListenable`
/// without destroying/recreating GoRouter on transient `isLoading`, `error`,
/// or `selectedCity` updates.
class _AuthRouterRefreshNotifier extends ChangeNotifier {
  _AuthRouterRefreshNotifier(this._ref) {
    _subscription = _ref.listen<AuthState>(
      authControllerProvider,
      (previous, next) {
        final prevAuth = previous?.isAuthenticated ?? false;
        final nextAuth = next.isAuthenticated;
        final prevNeedsOnboarding = previous?.needsOnboarding ?? false;
        final nextNeedsOnboarding = next.needsOnboarding;
        final prevRole = previous?.profile?.accountType;
        final nextRole = next.profile?.accountType;

        if (prevAuth != nextAuth ||
            prevNeedsOnboarding != nextNeedsOnboarding ||
            prevRole != nextRole) {
          notifyListeners();
        }
      },
    );
  }

  final Ref _ref;
  late final ProviderSubscription<AuthState> _subscription;

  @override
  void dispose() {
    _subscription.close();
    super.dispose();
  }
}

final appRouterProvider = Provider<GoRouter>((ref) {
  final refreshNotifier = _AuthRouterRefreshNotifier(ref);

  final router = GoRouter(
    initialLocation: '/welcome',
    refreshListenable: refreshNotifier,
    redirect: (context, state) {
      final authState = ref.read(authControllerProvider);
      final path = state.uri.path;
      final isPublic = path == '/welcome' || path == '/auth';

      if (authState.isAuthenticated && authState.needsOnboarding) {
        return path == '/onboarding' ? null : '/onboarding';
      }

      if (authState.isAuthenticated &&
          !authState.needsOnboarding &&
          (isPublic || path == '/onboarding')) {
        return homeRouteForRole(authState.profile?.accountType);
      }

      // Enforce admin route guard at navigation layer (also enforced on Convex backend!)
      if (path.startsWith('/admin') &&
          authState.profile?.accountType != AccountType.admin) {
        return authState.isAuthenticated
            ? homeRouteForRole(authState.profile?.accountType)
            : '/welcome';
      }

      final isGuestBrowseable = isPublic ||
          path == '/customer' ||
          path == '/qr-scanner' ||
          path.startsWith('/table-session/') ||
          (path.startsWith('/restaurant/') && !path.contains('/table/'));

      if (!authState.isAuthenticated && !isGuestBrowseable) {
        return '/welcome';
      }
      return null;
    },
    routes: [
      GoRoute(
        path: '/welcome',
        builder: (_, __) => const WelcomeScreen(),
      ),
      GoRoute(
        path: '/auth',
        builder: (_, __) => const AuthScreen(),
      ),
      GoRoute(
        path: '/onboarding',
        builder: (_, __) => const OnboardingScreen(),
      ),
      GoRoute(
        path: '/customer',
        builder: (_, __) => const CustomerShell(),
      ),
      GoRoute(
        path: '/restaurant',
        builder: (_, __) => const RestaurantShell(),
      ),
      GoRoute(
        path: '/admin',
        builder: (_, __) => const AdminShell(),
      ),
      GoRoute(
        path: '/restaurant/:id',
        builder: (_, state) => RestaurantDetailScreen(
          restaurantId: state.pathParameters['id']!,
        ),
      ),
      GoRoute(
        path: '/cart',
        builder: (_, __) => const CartScreen(),
      ),
      GoRoute(
        path: '/checkout',
        builder: (_, __) => const CheckoutScreen(),
      ),
      GoRoute(
        path: '/payment',
        builder: (_, state) {
          final extra = (state.extra as Map<String, dynamic>?) ?? const {};
          return PaymentScreen(
            orderId: extra['orderId']?.toString(),
            tableSessionId: extra['tableSessionId']?.toString(),
            partialAmountMinor: extra['partialAmountMinor'] as int?,
            title: (extra['title'] ?? 'ChopPay Payment').toString(),
            amountMinor: (extra['amountMinor'] as int?) ?? 0,
          );
        },
      ),
      GoRoute(
        path: '/qr-scanner',
        builder: (_, __) => const QrScannerScreen(),
      ),
      GoRoute(
        path: '/table-session/:token',
        builder: (_, state) => TableSessionScreen(
          qrToken: Uri.decodeComponent(state.pathParameters['token']!),
        ),
      ),
      GoRoute(
        path: '/order/:id',
        builder: (_, state) => OrderTrackingScreen(
          orderId: state.pathParameters['id']!,
        ),
      ),
      GoRoute(
        path: '/addresses',
        builder: (_, __) => const SavedAddressesScreen(),
      ),
      GoRoute(
        path: '/payments-receipts',
        builder: (_, __) => const PaymentsReceiptsScreen(),
      ),
      GoRoute(
        path: '/favourites',
        builder: (_, __) => const FavouriteRestaurantsScreen(),
      ),
      GoRoute(
        path: '/notifications',
        builder: (_, __) => const NotificationsScreen(),
      ),
      GoRoute(
        path: '/restaurant/:restaurantId/table/:tableId',
        builder: (_, state) => StaffTableOrderScreen(
          restaurantId: state.pathParameters['restaurantId']!,
          tableId: state.pathParameters['tableId']!,
          tableNumber: state.uri.queryParameters['number'],
        ),
      ),
    ],
  );

  ref.onDispose(() {
    refreshNotifier.dispose();
    router.dispose();
  });

  return router;
});
