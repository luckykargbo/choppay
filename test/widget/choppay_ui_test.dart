import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:choppay/core/theme/choppay_theme.dart';
import 'package:choppay/core/widgets/choppay_states.dart';
import 'package:choppay/features/ai_assistant/presentation/ai_assistant_screen.dart';
import 'package:choppay/features/authentication/presentation/auth_screen.dart';
import 'package:choppay/features/authentication/presentation/welcome_screen.dart';
import 'package:choppay/features/onboarding/presentation/onboarding_screen.dart';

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
}
