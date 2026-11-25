import 'package:flutter/material.dart';
import '../theme/choppay_colors.dart';

class ChopPayLoadingView extends StatelessWidget {
  const ChopPayLoadingView({super.key, this.message = 'Loading...'});

  final String message;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const CircularProgressIndicator(color: ChopPayColors.primaryGreen),
            const SizedBox(height: 16),
            Text(
              message,
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: ChopPayColors.textSecondary,
                  ),
            ),
          ],
        ),
      ),
    );
  }
}

class ChopPayEmptyState extends StatelessWidget {
  const ChopPayEmptyState({
    super.key,
    required this.icon,
    required this.title,
    required this.subtitle,
    this.actionLabel,
    this.onAction,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 68,
              height: 68,
              decoration: const BoxDecoration(
                color: ChopPayColors.subtleSuccessGreen,
                shape: BoxShape.circle,
              ),
              child: Icon(icon, size: 32, color: ChopPayColors.secondaryGreen),
            ),
            const SizedBox(height: 16),
            Text(
              title,
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: 6),
            Text(
              subtitle,
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.bodySmall,
            ),
            if (actionLabel != null && onAction != null) ...[
              const SizedBox(height: 18),
              SizedBox(
                width: 220,
                child: ElevatedButton(
                  onPressed: onAction,
                  child: Text(actionLabel!),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class ChopPayErrorState extends StatelessWidget {
  const ChopPayErrorState({
    super.key,
    required this.message,
    this.onRetry,
  });

  final String message;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 64,
              height: 64,
              decoration: const BoxDecoration(
                color: ChopPayColors.errorSurface,
                shape: BoxShape.circle,
              ),
              child: const Icon(
                Icons.wifi_off_rounded,
                size: 30,
                color: ChopPayColors.error,
              ),
            ),
            const SizedBox(height: 14),
            Text(
              'Something went wrong',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: 6),
            Text(
              message,
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.bodySmall,
            ),
            if (onRetry != null) ...[
              const SizedBox(height: 16),
              SizedBox(
                width: 180,
                child: OutlinedButton.icon(
                  onPressed: onRetry,
                  icon: const Icon(Icons.refresh_rounded, size: 18),
                  label: const Text('Try Again'),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class ChopPayStatusBadge extends StatelessWidget {
  const ChopPayStatusBadge({
    super.key,
    required this.label,
    this.isPositive = true,
    this.isWarning = false,
    this.isError = false,
  });

  final String label;
  final bool isPositive;
  final bool isWarning;
  final bool isError;

  @override
  Widget build(BuildContext context) {
    Color bg = ChopPayColors.subtleSuccessGreen;
    Color fg = ChopPayColors.darkGreen;
    if (isError) {
      bg = ChopPayColors.errorSurface;
      fg = ChopPayColors.error;
    } else if (isWarning) {
      bg = ChopPayColors.warningSurface;
      fg = ChopPayColors.warning;
    } else if (!isPositive) {
      bg = ChopPayColors.background;
      fg = ChopPayColors.textSecondary;
    }

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(20),
      ),
      child: Text(
        label,
        style: TextStyle(
          color: fg,
          fontSize: 11.5,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}

/// Mandatory transparent banner whenever running in Development Payment Simulator mode.
class SimulationModeBanner extends StatelessWidget {
  const SimulationModeBanner({
    super.key,
    this.text =
        'DEVELOPMENT PAYMENT SIMULATOR — Monime live credentials are not set. No real money is transferred.',
  });

  final String text;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: ChopPayColors.warningSurface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: ChopPayColors.warning.withValues(alpha: 0.35),
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(
            Icons.science_outlined,
            color: ChopPayColors.warning,
            size: 18,
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              text,
              style: const TextStyle(
                color: ChopPayColors.warning,
                fontSize: 12,
                fontWeight: FontWeight.w600,
                height: 1.35,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
