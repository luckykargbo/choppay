/// Sierra Leone domain constants, currency helpers, and labels for ChopPay.
class AppConstants {
  AppConstants._();

  static const String appName = 'ChopPay';
  static const String tagline = 'Order Food. Pay Easily. Enjoy More.';
  static const String currencyCode = 'SLE';
  static const String currencySymbol = 'NLe';

  /// Formats integer minor currency units (e.g., 9500 -> "NLe 95.00").
  /// Avoids floating-point rounding bugs in financial calculations.
  static String formatMoney(int amountMinor, {String symbol = currencySymbol}) {
    final isNegative = amountMinor < 0;
    final abs = amountMinor.abs();
    final major = abs ~/ 100;
    final minor = (abs % 100).toString().padLeft(2, '0');
    final formattedMajor = _addThousandsSeparators(major);
    return '${isNegative ? '-' : ''}$symbol $formattedMajor.$minor';
  }

  static String _addThousandsSeparators(int value) {
    final s = value.toString();
    final buf = StringBuffer();
    for (int i = 0; i < s.length; i++) {
      final posFromEnd = s.length - i;
      buf.write(s[i]);
      if (posFromEnd > 1 && posFromEnd % 3 == 1) {
        buf.write(',');
      }
    }
    return buf.toString();
  }

  static const List<String> sierraLeoneCities = [
    'Freetown',
    'Bo',
    'Kenema',
    'Makeni',
    'Koidu',
    'Waterloo',
    'Port Loko',
    'Lunsar',
    'Bonthe',
    'Kabala',
    'Kailahun',
    'Moyamba',
    'Pujehun',
    'Magburaka',
  ];

  static const Map<String, String> cityToDistrict = {
    'Freetown': 'Western Area Urban',
    'Waterloo': 'Western Area Rural',
    'Bo': 'Bo District',
    'Kenema': 'Kenema District',
    'Makeni': 'Bombali District',
    'Koidu': 'Kono District',
    'Port Loko': 'Port Loko District',
    'Lunsar': 'Port Loko District',
    'Bonthe': 'Bonthe District',
    'Kabala': 'Koinadugu District',
    'Kailahun': 'Kailahun District',
    'Moyamba': 'Moyamba District',
    'Pujehun': 'Pujehun District',
    'Magburaka': 'Tonkolili District',
  };

  static const List<String> foodCategories = [
    'All',
    'Rice & Local',
    'Grilled',
    'Burgers',
    'Pizza',
    'Seafood',
    'Drinks',
  ];

  static const List<String> aiSuggestedPrompts = [
    'What food can I buy with NLe 100?',
    'Where can I get good jollof rice?',
    'Find me pizza in Freetown',
    'Food for two people with a budget of NLe 250',
    'Show me the cheapest meals available',
    'Find a restaurant that offers dine-in',
  ];

  static String orderStatusLabel(String status) {
    switch (status) {
      case 'pending':
        return 'Pending';
      case 'confirmed':
        return 'Confirmed';
      case 'preparing':
        return 'Preparing';
      case 'ready_for_collection':
        return 'Ready for Collection';
      case 'out_for_delivery':
        return 'Out for Delivery';
      case 'completed':
        return 'Completed';
      case 'cancelled':
        return 'Cancelled';
      case 'rejected':
        return 'Rejected';
      default:
        return status;
    }
  }
}
