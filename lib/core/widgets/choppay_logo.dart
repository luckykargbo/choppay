import 'package:flutter/material.dart';
import '../constants/app_constants.dart';
import '../theme/choppay_colors.dart';

/// Official ChopPay brand mark — inspired by the approved chef-hat & bowl motif,
/// redesigned in Sierra Leone's green-and-white colour identity.
class ChopPayLogo extends StatelessWidget {
  const ChopPayLogo({
    super.key,
    this.size = 36,
    this.showTagline = false,
    this.centered = true,
  });

  final double size;
  final bool showTagline;
  final bool centered;

  @override
  Widget build(BuildContext context) {
    final align = centered ? CrossAxisAlignment.center : CrossAxisAlignment.start;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: align,
      children: [
        Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular((size + 8) * 0.26),
              child: Container(
                width: size + 8,
                height: size + 8,
                decoration: BoxDecoration(
                  color: ChopPayColors.primaryGreen,
                  border: Border.all(
                    color: ChopPayColors.primaryGreen.withValues(alpha: 0.25),
                  ),
                ),
                child: Image.asset(
                  'assets/icon/choppay_app_icon.png',
                  fit: BoxFit.cover,
                  filterQuality: FilterQuality.high,
                  errorBuilder: (_, __, ___) => Icon(
                    Icons.restaurant_menu_rounded,
                    color: Colors.white,
                    size: size * 0.62,
                  ),
                ),
              ),
            ),
            const SizedBox(width: 10),
            Flexible(
              child: RichText(
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                text: TextSpan(
                style: TextStyle(
                  fontSize: size * 0.85,
                  fontWeight: FontWeight.w800,
                  letterSpacing: -0.8,
                ),
                children: const [
                  TextSpan(
                    text: 'Chop',
                    style: TextStyle(color: ChopPayColors.textPrimary),
                  ),
                  TextSpan(
                    text: 'Pay',
                    style: TextStyle(color: ChopPayColors.primaryGreen),
                  ),
                ],
              ),
              ),
            ),
          ],
        ),
        if (showTagline) ...[
          const SizedBox(height: 6),
          Text(
            AppConstants.tagline,
            style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: ChopPayColors.textSecondary,
                  fontWeight: FontWeight.w500,
                  fontStyle: FontStyle.italic,
                ),
          ),
        ],
      ],
    );
  }
}
