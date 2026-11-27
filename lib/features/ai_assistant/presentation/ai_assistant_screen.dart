import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/constants/app_constants.dart';
import '../../../core/theme/choppay_colors.dart';
import '../../../core/widgets/choppay_cards.dart';
import '../../../data/models/choppay_models.dart';
import '../../../data/repositories/choppay_repository.dart';
import '../../cart/providers/cart_provider.dart';

final pendingAiPromptProvider = StateProvider<String?>((ref) => null);

/// Screen 5.4 — AI Food & Restaurant Assistant
/// Grounded strictly in real Convex database queries — never hallucinates
/// restaurants, availability, or prices. Supports NLe budget queries,
/// multi-person budgets, city filters, delivery/dine-in/pre-order intents,
/// direct Add-to-Cart, and database fallback when LLM is unavailable.
class AiAssistantScreen extends ConsumerStatefulWidget {
  const AiAssistantScreen({super.key});

  @override
  ConsumerState<AiAssistantScreen> createState() => _AiAssistantScreenState();
}

class _AiAssistantScreenState extends ConsumerState<AiAssistantScreen> {
  final _inputCtrl = TextEditingController();
  final _scrollCtrl = ScrollController();
  final List<AiAssistantMessage> _messages = [
    const AiAssistantMessage(
      id: 'welcome_ai',
      isUser: false,
      text:
          'Hello! I am your ChopPay Food Assistant for Sierra Leone. Ask me for dishes, restaurants, delivery, dine-in, or your exact budget in NLe — I always search real live menus.',
    ),
  ];

  String? _conversationId;
  bool _isThinking = false;

  @override
  void dispose() {
    _inputCtrl.dispose();
    _scrollCtrl.dispose();
    super.dispose();
  }

  Future<void> _sendPrompt(String prompt) async {
    final clean = prompt.trim();
    if (clean.isEmpty || _isThinking) return;

    setState(() {
      _messages.add(
        AiAssistantMessage(
          id: 'u_${DateTime.now().millisecondsSinceEpoch}',
          isUser: true,
          text: clean,
        ),
      );
      _isThinking = true;
    });
    _inputCtrl.clear();
    _scrollToBottom();

    try {
      final repo = ref.read(chopPayRepositoryProvider);
      final res = await repo.askFoodAssistant(
        prompt: clean,
        conversationId: _conversationId,
      );

      _conversationId = res['conversationId']?.toString() ?? _conversationId;

      final meals = (res['meals'] as List? ?? [])
          .map((e) => FoodItemModel.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList();
      final alternatives = (res['alternatives'] as List? ?? [])
          .map((e) => FoodItemModel.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList();
      final restaurants = (res['restaurants'] as List? ?? [])
          .map((e) => RestaurantModel.fromJson(Map<String, dynamic>.from(e as Map)))
          .toList();

      if (!mounted) return;
      setState(() {
        _messages.add(
          AiAssistantMessage(
            id: 'a_${DateTime.now().millisecondsSinceEpoch}',
            isUser: false,
            text: (res['assistantText'] ?? 'Here is what I found on ChopPay.').toString(),
            meals: meals,
            alternatives: alternatives,
            restaurants: restaurants,
            usedFallback: res['usedFallbackParser'] == true,
          ),
        );
        _isThinking = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _messages.add(
          AiAssistantMessage(
            id: 'err_${DateTime.now().millisecondsSinceEpoch}',
            isUser: false,
            text:
                'I could not reach the ChopPay search backend right now (${e.toString()}). Please verify your internet connection or Convex configuration.',
          ),
        );
        _isThinking = false;
      });
    }
    _scrollToBottom();
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scrollCtrl.hasClients) {
        _scrollCtrl.animateTo(
          _scrollCtrl.position.maxScrollExtent + 120,
          duration: const Duration(milliseconds: 260),
          curve: Curves.easeOut,
        );
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final queuedPrompt = ref.watch(pendingAiPromptProvider);
    if (queuedPrompt != null && queuedPrompt.isNotEmpty) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        ref.read(pendingAiPromptProvider.notifier).state = null;
        _sendPrompt(queuedPrompt);
      });
    }

    return Scaffold(
      appBar: AppBar(
        title: const Row(
          children: [
            Icon(Icons.auto_awesome_rounded, color: ChopPayColors.primaryGreen, size: 22),
            SizedBox(width: 8),
            Flexible(
              child: Text(
                'ChopPay AI Assistant',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ],
        ),
        actions: [
          Consumer(
            builder: (context, ref, _) {
              final count = ref.watch(cartProvider).totalItemCount;
              if (count == 0) return const SizedBox.shrink();
              return IconButton(
                tooltip: 'Open Cart',
                onPressed: () => context.push('/cart'),
                icon: Badge(
                  label: Text('$count'),
                  backgroundColor: ChopPayColors.primaryGreen,
                  child: const Icon(Icons.shopping_bag_outlined),
                ),
              );
            },
          ),
          IconButton(
            tooltip: 'Clear conversation',
            icon: const Icon(Icons.delete_outline_rounded),
            onPressed: () async {
              setState(() {
                _conversationId = null;
                _messages.removeRange(1, _messages.length);
              });
              try {
                await ref.read(chopPayRepositoryProvider).clearAiConversations();
              } catch (_) {}
            },
          ),
        ],
      ),
      body: Column(
        children: [
          // Suggested prompts strip
          SizedBox(
            height: 46,
            child: ListView.separated(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
              scrollDirection: Axis.horizontal,
              itemCount: AppConstants.aiSuggestedPrompts.length,
              separatorBuilder: (_, __) => const SizedBox(width: 8),
              itemBuilder: (_, i) {
                final suggestion = AppConstants.aiSuggestedPrompts[i];
                return ActionChip(
                  label: Text(suggestion, style: const TextStyle(fontSize: 12)),
                  onPressed: () => _sendPrompt(suggestion),
                );
              },
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: ListView.builder(
              controller: _scrollCtrl,
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 20),
              itemCount: _messages.length + (_isThinking ? 1 : 0),
              itemBuilder: (ctx, i) {
                if (_isThinking && i == _messages.length) {
                  return const _TypingIndicator();
                }
                final msg = _messages[i];
                return _MessageBubble(
                  message: msg,
                  onAddMealToCart: (meal) async {
                    final ok = await ref.read(cartProvider.notifier).addItem(
                          restaurantId: meal.restaurantId,
                          restaurantName: meal.restaurantName ?? 'Restaurant',
                          deliveryFeeMinor: 2500,
                          foodItem: meal,
                        );
                    if (!context.mounted) return;
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(
                        content: Text(
                          ok
                              ? '${meal.name} added to cart'
                              : 'Clear items from another restaurant in your cart first.',
                        ),
                      ),
                    );
                  },
                  onOpenRestaurant: (id) => context.push('/restaurant/$id'),
                );
              },
            ),
          ),
          // Message Input
          SafeArea(
            top: false,
            child: Container(
              padding: const EdgeInsets.fromLTRB(14, 10, 14, 12),
              decoration: const BoxDecoration(
                color: ChopPayColors.white,
                border: Border(top: BorderSide(color: ChopPayColors.border)),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _inputCtrl,
                      textInputAction: TextInputAction.send,
                      onSubmitted: _sendPrompt,
                      decoration: const InputDecoration(
                        hintText: 'e.g. "Food for 2 people under NLe 250"',
                        contentPadding: EdgeInsets.symmetric(
                          horizontal: 14,
                          vertical: 12,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  IconButton.filled(
                    style: IconButton.styleFrom(
                      backgroundColor: ChopPayColors.primaryGreen,
                      foregroundColor: ChopPayColors.white,
                      minimumSize: const Size(48, 48),
                    ),
                    onPressed: _isThinking ? null : () => _sendPrompt(_inputCtrl.text),
                    icon: const Icon(Icons.send_rounded),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _MessageBubble extends StatelessWidget {
  const _MessageBubble({
    required this.message,
    required this.onAddMealToCart,
    required this.onOpenRestaurant,
  });

  final AiAssistantMessage message;
  final ValueChanged<FoodItemModel> onAddMealToCart;
  final ValueChanged<String> onOpenRestaurant;

  @override
  Widget build(BuildContext context) {
    final isUser = message.isUser;
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(
        crossAxisAlignment: isUser ? CrossAxisAlignment.end : CrossAxisAlignment.start,
        children: [
          Container(
            constraints: BoxConstraints(
              maxWidth: MediaQuery.of(context).size.width * 0.84,
            ),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            decoration: BoxDecoration(
              color: isUser ? ChopPayColors.primaryGreen : ChopPayColors.white,
              borderRadius: BorderRadius.circular(16),
              border: isUser ? null : Border.all(color: ChopPayColors.border),
            ),
            child: Text(
              message.text,
              style: TextStyle(
                color: isUser ? ChopPayColors.white : ChopPayColors.textPrimary,
                fontSize: 14,
                height: 1.4,
              ),
            ),
          ),
          if (message.meals.isNotEmpty) ...[
            const SizedBox(height: 10),
            ...message.meals.map(
              (meal) => Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: FoodItemCard(
                  name: meal.name,
                  restaurantName:
                      '${meal.restaurantName ?? ''} ${meal.restaurantCity != null ? '• ${meal.restaurantCity}' : ''}',
                  description: meal.description,
                  priceMinor: meal.priceMinor,
                  isAvailable: meal.canOrder,
                  imageUrl: meal.imageUrl,
                  onTap: () => onOpenRestaurant(meal.restaurantId),
                  onAddToCart: () => onAddMealToCart(meal),
                ),
              ),
            ),
          ],
          if (message.alternatives.isNotEmpty) ...[
            const SizedBox(height: 8),
            const Text(
              'Closest available alternatives:',
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: ChopPayColors.textSecondary,
              ),
            ),
            const SizedBox(height: 6),
            ...message.alternatives.map(
              (alt) => Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: FoodItemCard(
                  name: alt.name,
                  restaurantName: alt.restaurantName,
                  description: alt.description,
                  priceMinor: alt.priceMinor,
                  isAvailable: alt.canOrder,
                  imageUrl: alt.imageUrl,
                  onTap: () => onOpenRestaurant(alt.restaurantId),
                  onAddToCart: () => onAddMealToCart(alt),
                ),
              ),
            ),
          ],
          if (message.restaurants.isNotEmpty && message.meals.isEmpty) ...[
            const SizedBox(height: 10),
            ...message.restaurants.map(
              (r) => Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: RestaurantCard(
                  name: r.name,
                  cuisine: r.cuisineLabel,
                  city: r.city,
                  rating: r.averageRating,
                  reviewCount: r.reviewCount,
                  deliveryMinutes: r.estimatedDeliveryMinutes,
                  isOpen: r.isOpenNow,
                  isVerified: true,
                  imageUrl: r.logoUrl,
                  onTap: () => onOpenRestaurant(r.id),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _TypingIndicator extends StatelessWidget {
  const _TypingIndicator();

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerLeft,
      child: Container(
        margin: const EdgeInsets.only(bottom: 12),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: ChopPayColors.subtleSuccessGreen,
          borderRadius: BorderRadius.circular(14),
        ),
        child: const Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            SizedBox(
              width: 14,
              height: 14,
              child: CircularProgressIndicator(
                strokeWidth: 2,
                color: ChopPayColors.primaryGreen,
              ),
            ),
            SizedBox(width: 10),
            Text(
              'Searching real menus on ChopPay...',
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w500,
                color: ChopPayColors.darkGreen,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
