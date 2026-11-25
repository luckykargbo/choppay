import 'package:flutter/material.dart';
import '../constants/app_constants.dart';
import '../theme/choppay_colors.dart';
import 'choppay_states.dart';

class SectionHeader extends StatelessWidget {
  const SectionHeader({
    super.key,
    required this.title,
    this.actionLabel,
    this.onAction,
  });

  final String title;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(title, style: Theme.of(context).textTheme.titleMedium),
        if (actionLabel != null && onAction != null)
          TextButton(
            onPressed: onAction,
            style: TextButton.styleFrom(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              minimumSize: Size.zero,
              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(actionLabel!),
                const SizedBox(width: 2),
                const Icon(Icons.arrow_forward_rounded, size: 15),
              ],
            ),
          ),
      ],
    );
  }
}

class RestaurantCard extends StatelessWidget {
  const RestaurantCard({
    super.key,
    required this.name,
    required this.cuisine,
    required this.city,
    required this.rating,
    required this.reviewCount,
    required this.deliveryMinutes,
    required this.isOpen,
    required this.isVerified,
    this.imageUrl,
    this.isFavourite = false,
    this.onTap,
    this.onToggleFavourite,
    this.supportsDelivery = true,
    this.supportsDineIn = true,
    this.supportsPreOrder = true,
  });

  final String name;
  final String cuisine;
  final String city;
  final double rating;
  final int reviewCount;
  final int deliveryMinutes;
  final bool isOpen;
  final bool isVerified;
  final String? imageUrl;
  final bool isFavourite;
  final VoidCallback? onTap;
  final VoidCallback? onToggleFavourite;
  final bool supportsDelivery;
  final bool supportsDineIn;
  final bool supportsPreOrder;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(16),
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: ChopPayColors.white,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: ChopPayColors.border),
        ),
        child: Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: SizedBox(
                width: 86,
                height: 86,
                child: imageUrl != null && imageUrl!.isNotEmpty
                    ? Image.network(
                        imageUrl!,
                        fit: BoxFit.cover,
                        errorBuilder: (_, __, ___) => _imagePlaceholder(),
                      )
                    : _imagePlaceholder(),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Row(
                          children: [
                            Flexible(
                              child: Text(
                                name,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: Theme.of(context).textTheme.titleSmall,
                              ),
                            ),
                            if (isVerified) ...[
                              const SizedBox(width: 4),
                              const Icon(
                                Icons.verified_rounded,
                                size: 16,
                                color: ChopPayColors.secondaryGreen,
                              ),
                            ],
                          ],
                        ),
                      ),
                      if (onToggleFavourite != null)
                        GestureDetector(
                          onTap: onToggleFavourite,
                          child: Icon(
                            isFavourite
                                ? Icons.favorite_rounded
                                : Icons.favorite_border_rounded,
                            size: 20,
                            color: isFavourite
                                ? ChopPayColors.primaryGreen
                                : ChopPayColors.textSecondary,
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 3),
                  Text(
                    '$cuisine • $city',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      const Icon(
                        Icons.star_rounded,
                        size: 16,
                        color: ChopPayColors.ratingStar,
                      ),
                      const SizedBox(width: 3),
                      Text(
                        rating.toStringAsFixed(1),
                        style: const TextStyle(
                          fontWeight: FontWeight.w700,
                          fontSize: 12.5,
                          color: ChopPayColors.textPrimary,
                        ),
                      ),
                      Text(
                        ' ($reviewCount)',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                      const SizedBox(width: 10),
                      const Icon(
                        Icons.schedule_rounded,
                        size: 14,
                        color: ChopPayColors.textSecondary,
                      ),
                      const SizedBox(width: 3),
                      Text(
                        '$deliveryMinutes min',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                      const Spacer(),
                      ChopPayStatusBadge(
                        label: isOpen ? 'Open' : 'Closed',
                        isPositive: isOpen,
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _imagePlaceholder() {
    return Container(
      color: ChopPayColors.subtleSuccessGreen,
      child: const Icon(
        Icons.storefront_rounded,
        color: ChopPayColors.secondaryGreen,
        size: 32,
      ),
    );
  }
}

class FoodItemCard extends StatelessWidget {
  const FoodItemCard({
    super.key,
    required this.name,
    required this.description,
    required this.priceMinor,
    required this.isAvailable,
    this.restaurantName,
    this.imageUrl,
    this.onTap,
    this.onAddToCart,
  });

  final String name;
  final String description;
  final int priceMinor;
  final bool isAvailable;
  final String? restaurantName;
  final String? imageUrl;
  final VoidCallback? onTap;
  final VoidCallback? onAddToCart;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(16),
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: ChopPayColors.white,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: ChopPayColors.border),
        ),
        child: Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: SizedBox(
                width: 78,
                height: 78,
                child: imageUrl != null && imageUrl!.isNotEmpty
                    ? Image.network(
                        imageUrl!,
                        fit: BoxFit.cover,
                        errorBuilder: (_, __, ___) => _placeholder(),
                      )
                    : _placeholder(),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.titleSmall,
                  ),
                  if (restaurantName != null && restaurantName!.isNotEmpty) ...[
                    const SizedBox(height: 2),
                    Text(
                      restaurantName!,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 12,
                        color: ChopPayColors.secondaryGreen,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ],
                  const SizedBox(height: 3),
                  Text(
                    description,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                  const SizedBox(height: 8),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        AppConstants.formatMoney(priceMinor),
                        style: const TextStyle(
                          fontWeight: FontWeight.w700,
                          fontSize: 14.5,
                          color: ChopPayColors.darkGreen,
                        ),
                      ),
                      if (!isAvailable)
                        const ChopPayStatusBadge(
                          label: 'Sold Out',
                          isError: true,
                        )
                      else if (onAddToCart != null)
                        InkWell(
                          onTap: onAddToCart,
                          borderRadius: BorderRadius.circular(10),
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 12,
                              vertical: 6,
                            ),
                            decoration: BoxDecoration(
                              color: ChopPayColors.primaryGreen,
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: const Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(Icons.add, size: 16, color: ChopPayColors.white),
                                SizedBox(width: 4),
                                Text(
                                  'Add',
                                  style: TextStyle(
                                    color: ChopPayColors.white,
                                    fontWeight: FontWeight.w600,
                                    fontSize: 12.5,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _placeholder() {
    return Container(
      color: ChopPayColors.subtleSuccessGreen,
      child: const Icon(
        Icons.fastfood_rounded,
        color: ChopPayColors.secondaryGreen,
        size: 28,
      ),
    );
  }
}
