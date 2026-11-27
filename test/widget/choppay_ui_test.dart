import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:choppay/core/routing/app_router.dart';
import 'package:choppay/core/services/convex_client_service.dart';
import 'package:choppay/core/services/google_auth_service.dart';
import 'package:choppay/core/theme/choppay_theme.dart';
import 'package:choppay/core/widgets/choppay_states.dart';
import 'package:choppay/data/models/choppay_models.dart';
import 'package:choppay/data/repositories/choppay_repository.dart';
import 'package:choppay/features/ai_assistant/presentation/ai_assistant_screen.dart';
import 'package:choppay/features/authentication/presentation/auth_screen.dart';
import 'package:choppay/features/authentication/presentation/welcome_screen.dart';
import 'package:choppay/features/authentication/providers/auth_provider.dart';
import 'package:choppay/features/customer_home/presentation/customer_shell.dart';
import 'package:choppay/features/onboarding/presentation/onboarding_screen.dart';
import 'package:choppay/features/restaurant_dashboard/presentation/restaurant_shell.dart';

class _TestAuthController extends AuthController {
  _TestAuthController()
      : super(
          GoogleAuthService(),
          ChopPayRepository(ConvexClientService(deploymentUrl: 'https://test.convex.cloud')),
        );

  void emitState(AuthState next) {
    state = next;
  }
}

UserProfile _sampleProfile({
  required AccountType accountType,
  required bool onboardingCompleted,
}) {
  return UserProfile(
    id: 'prof_test_1',
    email: 'tester@choppay.sl',
    fullName: 'Sierra Tester',
    accountType: accountType,
    onboardingCompleted: onboardingCompleted,
    defaultCity: 'Freetown',
    defaultDistrict: 'Western Area Urban',
    status: 'active',
  );
}

void main() {
  testWidgets('WelcomeScreen renders ChopPay Sierra Leone branding and 3 feature pillars', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: ChopPayTheme.lightTheme(),
          home: const WelcomeScreen(),
        ),
      ),
    );

    expect(find.textContaining('Order Food. Pay Easily. Enjoy More.'), findsOneWidget);
    expect(find.text('Find\nRestaurants'), findsOneWidget);
    expect(find.text('Chat &\nOrder'), findsOneWidget);
    expect(find.text('Pay with\nQR Code'), findsOneWidget);
    expect(find.text('Get Started with Google'), findsOneWidget);
  });

  testWidgets('AuthScreen enforces Google OAuth ONLY (no Apple, Phone, or Facebook login)', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: ChopPayTheme.lightTheme(),
          home: const AuthScreen(),
        ),
      ),
    );

    expect(find.text('Continue with Google'), findsOneWidget);
    expect(find.textContaining('Apple'), findsNothing);
    expect(find.textContaining('SMS'), findsNothing);
    expect(find.textContaining('Facebook'), findsNothing);
  });

  testWidgets('SimulationModeBanner clearly labels development payment simulation', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: ChopPayTheme.lightTheme(),
        home: const Scaffold(body: SimulationModeBanner()),
      ),
    );

    expect(find.textContaining('DEVELOPMENT PAYMENT SIMULATOR'), findsOneWidget);
    expect(find.textContaining('No real money is transferred'), findsOneWidget);
  });

  testWidgets('OnboardingScreen exposes Customer, Restaurant Owner & Business ONLY (never Admin)', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: ChopPayTheme.lightTheme(),
          home: const OnboardingScreen(),
        ),
      ),
    );

    expect(find.text('Individual Customer'), findsOneWidget);
    expect(find.text('Individual Restaurant Owner'), findsOneWidget);
    expect(find.text('Registered Company / Business'), findsOneWidget);
    expect(find.textContaining('Administrator'), findsNothing);
  });

  testWidgets('AiAssistantScreen renders Sierra Leone budget suggestions and grounded welcome copy', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          theme: ChopPayTheme.lightTheme(),
          home: const AiAssistantScreen(),
        ),
      ),
    );

    expect(find.text('ChopPay AI Assistant'), findsOneWidget);
    expect(find.text('What food can I buy with NLe 100?'), findsOneWidget);
    expect(find.textContaining('always search real live menus'), findsOneWidget);
  });

  testWidgets('Core screens render cleanly without overflow on compact 360x640 Android devices', (tester) async {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    for (final screen in const <Widget>[
      WelcomeScreen(),
      AuthScreen(),
      OnboardingScreen(),
      AiAssistantScreen(),
    ]) {
      await tester.pumpWidget(
        ProviderScope(
          child: MaterialApp(
            theme: ChopPayTheme.lightTheme(),
            home: screen,
          ),
        ),
      );
      await tester.pump();
      expect(tester.takeException(), isNull);
    }
  });

  testWidgets(
      'GoRouter preserves /auth screen during isLoading/error and redirects returning users to their role dashboard',
      (tester) async {
    final testAuth = _TestAuthController();
    final container = ProviderContainer(
      overrides: [
        authControllerProvider.overrideWith((ref) => testAuth),
      ],
    );
    addTearDown(container.dispose);

    final router = container.read(appRouterProvider);
    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp.router(
          theme: ChopPayTheme.lightTheme(),
          routerConfig: router,
        ),
      ),
    );
    await tester.pumpAndSettle();

    String currentPath() =>
        router.routerDelegate.currentConfiguration.last.matchedLocation;

    // 1. Starts on /welcome -> push /auth (same imperative push used by WelcomeScreen button)
    expect(currentPath(), '/welcome');
    expect(find.byType(WelcomeScreen), findsOneWidget);
    router.push('/auth');
    await tester.pumpAndSettle();
    expect(currentPath(), '/auth');
    expect(find.byType(AuthScreen), findsOneWidget);

    // 2. Toggling isLoading and error MUST NOT reset GoRouter back to /welcome!
    testAuth.emitState(const AuthState(isLoading: true));
    await tester.pump();
    expect(currentPath(), '/auth');
    expect(find.byType(AuthScreen), findsOneWidget);

    testAuth.emitState(
      const AuthState(isLoading: false, error: 'Test OAuth error visible'),
    );
    await tester.pump();
    expect(currentPath(), '/auth');
    expect(find.byType(AuthScreen), findsOneWidget);
    expect(find.text('Test OAuth error visible'), findsOneWidget);

    // 3. New Google user (needsOnboarding: true) routes to /onboarding and keeps state during isLoading
    testAuth.emitState(
      AuthState(
        profile: _sampleProfile(
          accountType: AccountType.customer,
          onboardingCompleted: false,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(currentPath(), '/onboarding');
    expect(find.byType(OnboardingScreen), findsOneWidget);

    testAuth.emitState(
      AuthState(
        isLoading: true,
        profile: _sampleProfile(
          accountType: AccountType.customer,
          onboardingCompleted: false,
        ),
      ),
    );
    await tester.pump();
    expect(currentPath(), '/onboarding');
    expect(find.byType(OnboardingScreen), findsOneWidget);

    // 4. Completed Restaurant Owner routes directly to /restaurant (never stuck on /welcome!)
    testAuth.emitState(
      AuthState(
        profile: _sampleProfile(
          accountType: AccountType.restaurantOwner,
          onboardingCompleted: true,
        ),
        activeRestaurantId: 'rest_test_1',
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    expect(currentPath(), '/restaurant');
    expect(find.byType(RestaurantShell), findsOneWidget);

    // 5. Sign out returns to /welcome, and returning Customer routes directly to /customer
    testAuth.emitState(const AuthState());
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    expect(currentPath(), '/welcome');
    expect(find.byType(WelcomeScreen), findsOneWidget);

    testAuth.emitState(
      AuthState(
        profile: _sampleProfile(
          accountType: AccountType.customer,
          onboardingCompleted: true,
        ),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    expect(currentPath(), '/customer');
    expect(find.byType(CustomerShell), findsOneWidget);

    // 6. Changing city MUST NOT reset GoRouter back to /welcome
    testAuth.setSelectedCity('Bo');
    await tester.pump();
    expect(currentPath(), '/customer');
    expect(find.byType(CustomerShell), findsOneWidget);

    // 7. Floating Scan QR FAB is visible on Home (tab 0) and hidden on AI Chat (tab 2) & Profile (tab 4)
    expect(find.byType(FloatingActionButton), findsOneWidget);
    await tester.tap(find.text('AI Chat'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 350));
    expect(find.byType(FloatingActionButton), findsNothing);
    await tester.tap(find.text('Profile'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 350));
    expect(find.byType(FloatingActionButton), findsNothing);
    expect(find.text('Change Profile Picture'), findsOneWidget);
    await tester.tap(find.text('Home'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 350));
    expect(find.byType(FloatingActionButton), findsOneWidget);
  });
}
