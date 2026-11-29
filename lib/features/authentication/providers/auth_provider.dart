import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/services/google_auth_service.dart';
import '../../../data/models/choppay_models.dart';
import '../../../data/repositories/choppay_repository.dart';

class AuthState {
  const AuthState({
    this.isLoading = false,
    this.profile,
    this.activeRestaurantId,
    this.error,
    this.selectedCity = 'Freetown',
  });

  final bool isLoading;
  final UserProfile? profile;
  final String? activeRestaurantId;
  final String? error;
  final String selectedCity;

  bool get isAuthenticated => profile != null;
  bool get needsOnboarding => profile != null && !profile!.onboardingCompleted;

  AuthState copyWith({
    bool? isLoading,
    UserProfile? profile,
    bool clearProfile = false,
    String? activeRestaurantId,
    String? error,
    bool clearError = false,
    String? selectedCity,
  }) {
    return AuthState(
      isLoading: isLoading ?? this.isLoading,
      profile: clearProfile ? null : (profile ?? this.profile),
      activeRestaurantId: activeRestaurantId ?? this.activeRestaurantId,
      error: clearError ? null : (error ?? this.error),
      selectedCity: selectedCity ?? this.selectedCity,
    );
  }
}

final authControllerProvider =
    StateNotifierProvider<AuthController, AuthState>((ref) {
  return AuthController(
    ref.watch(googleAuthServiceProvider),
    ref.watch(chopPayRepositoryProvider),
  );
});

class AuthController extends StateNotifier<AuthState> {
  AuthController(this._googleAuth, this._repo) : super(const AuthState());

  final GoogleAuthService _googleAuth;
  final ChopPayRepository _repo;

  /// Attempts silent Google OAuth session restoration on app startup.
  Future<void> tryRestoreSession() async {
    final result = await _googleAuth.restoreSession();
    if (result == null) return;
    _repo.setAuthToken(result.idToken);
    try {
      final profile = await _repo.syncGoogleProfile(
        fullName: result.displayName,
        avatarUrl: result.photoUrl,
      );
      String? restId;
      final bundle = await _repo.getCurrentProfileBundle();
      if (bundle != null) {
        final owned = bundle['ownedRestaurants'] as List?;
        final staff = bundle['staffLinks'] as List?;
        if (owned != null && owned.isNotEmpty) {
          restId = (owned.first as Map)['_id']?.toString();
        } else if (staff != null && staff.isNotEmpty) {
          restId = (staff.first as Map)['restaurantId']?.toString();
        }
      }
      state = state.copyWith(
        profile: profile,
        activeRestaurantId: restId,
        selectedCity: profile.defaultCity,
      );
    } catch (_) {
      // Keep user on public welcome screen if token expired or offline
    }
  }

  /// Refreshes profile & restaurant/staff links after profile edit or staff invite acceptance.
  Future<void> refreshProfileBundle() async {
    try {
      final bundle = await _repo.getCurrentProfileBundle();
      if (bundle == null || bundle['profile'] == null) return;
      final profile = UserProfile.fromJson(
        Map<String, dynamic>.from(bundle['profile'] as Map),
      );
      String? restId = state.activeRestaurantId;
      final owned = bundle['ownedRestaurants'] as List?;
      final staff = bundle['staffLinks'] as List?;
      if (owned != null && owned.isNotEmpty) {
        restId = (owned.first as Map)['_id']?.toString();
      } else if (staff != null && staff.isNotEmpty) {
        restId = (staff.first as Map)['restaurantId']?.toString();
      }
      state = state.copyWith(
        profile: profile,
        activeRestaurantId: restId,
        selectedCity: profile.defaultCity,
      );
    } catch (_) {}
  }

  /// Sole authentication provider: Google OAuth -> verified Convex OIDC session.
  Future<bool> signInWithGoogle() async {
    state = state.copyWith(isLoading: true, clearError: true);
    try {
      final result = await _googleAuth.signInWithGoogle();
      if (result == null) {
        state = state.copyWith(isLoading: false);
        return false;
      }

      _repo.setAuthToken(result.idToken);
      final profile = await _repo.syncGoogleProfile(
        fullName: result.displayName,
        avatarUrl: result.photoUrl,
      );

      String? restId;
      final bundle = await _repo.getCurrentProfileBundle();
      if (bundle != null) {
        final owned = bundle['ownedRestaurants'] as List?;
        final staff = bundle['staffLinks'] as List?;
        if (owned != null && owned.isNotEmpty) {
          restId = (owned.first as Map)['_id']?.toString();
        } else if (staff != null && staff.isNotEmpty) {
          restId = (staff.first as Map)['restaurantId']?.toString();
        }
      }

      state = state.copyWith(
        isLoading: false,
        profile: profile,
        activeRestaurantId: restId,
        selectedCity: profile.defaultCity,
      );
      return true;
    } catch (e) {
      state = state.copyWith(
        isLoading: false,
        error: e.toString(),
      );
      return false;
    }
  }

  Future<bool> completeCustomerOnboarding({
    required String fullName,
    String? phoneNumber,
    required String defaultCity,
    required String defaultDistrict,
    required bool acceptedTerms,
  }) async {
    state = state.copyWith(isLoading: true, clearError: true);
    try {
      final updated = await _repo.completeCustomerOnboarding(
        fullName: fullName,
        phoneNumber: phoneNumber,
        defaultCity: defaultCity,
        defaultDistrict: defaultDistrict,
        acceptedTerms: acceptedTerms,
      );
      state = state.copyWith(
        isLoading: false,
        profile: updated,
        selectedCity: updated.defaultCity,
      );
      return true;
    } catch (e) {
      state = state.copyWith(isLoading: false, error: e.toString());
      return false;
    }
  }

  Future<bool> completeRestaurantOnboarding({
    required String accountKind,
    required String ownerFullName,
    required String phoneNumber,
    required bool acceptedTerms,
    String? legalBusinessName,
    String? tradingName,
    String? registrationNumber,
    String? businessAddress,
    required String restaurantName,
    required String restaurantDescription,
    required String cuisineLabel,
    required String restaurantAddress,
    required String city,
    required String district,
    required String operatingHours,
    required bool supportsDelivery,
    required bool supportsDineIn,
    required bool supportsPreOrder,
    String? verificationDocumentStorageId,
    String? registrationPaymentReference,
  }) async {
    state = state.copyWith(isLoading: true, clearError: true);
    try {
      final result = await _repo.completeRestaurantOnboarding(
        accountKind: accountKind,
        ownerFullName: ownerFullName,
        phoneNumber: phoneNumber,
        acceptedTerms: acceptedTerms,
        legalBusinessName: legalBusinessName,
        tradingName: tradingName,
        registrationNumber: registrationNumber,
        businessAddress: businessAddress,
        restaurantName: restaurantName,
        restaurantDescription: restaurantDescription,
        cuisineLabel: cuisineLabel,
        restaurantAddress: restaurantAddress,
        city: city,
        district: district,
        operatingHours: operatingHours,
        supportsDelivery: supportsDelivery,
        supportsDineIn: supportsDineIn,
        supportsPreOrder: supportsPreOrder,
        verificationDocumentStorageId: verificationDocumentStorageId,
        registrationPaymentReference: registrationPaymentReference,
      );

      final profile = UserProfile.fromJson(
        Map<String, dynamic>.from(result['profile'] as Map),
      );
      final restId = (result['restaurant'] as Map)['_id']?.toString();

      state = state.copyWith(
        isLoading: false,
        profile: profile,
        activeRestaurantId: restId,
        selectedCity: city,
      );
      return true;
    } catch (e) {
      state = state.copyWith(isLoading: false, error: e.toString());
      return false;
    }
  }

  void setSelectedCity(String city) {
    state = state.copyWith(selectedCity: city);
  }

  Future<void> signOut() async {
    await _googleAuth.signOut();
    _repo.setAuthToken(null);
    state = const AuthState();
  }
}
