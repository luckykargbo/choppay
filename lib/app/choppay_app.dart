import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/constants/app_constants.dart';
import '../core/routing/app_router.dart';
import '../core/theme/choppay_theme.dart';
import '../features/authentication/providers/auth_provider.dart';

class ChopPayApp extends ConsumerStatefulWidget {
  const ChopPayApp({super.key});

  @override
  ConsumerState<ChopPayApp> createState() => _ChopPayAppState();
}

class _ChopPayAppState extends ConsumerState<ChopPayApp> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      ref.read(authControllerProvider.notifier).tryRestoreSession();
    });
  }

  @override
  Widget build(BuildContext context) {
    final router = ref.watch(appRouterProvider);

    return MaterialApp.router(
      title: AppConstants.appName,
      debugShowCheckedModeBanner: false,
      theme: ChopPayTheme.lightTheme(),
      routerConfig: router,
    );
  }
}
