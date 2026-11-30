import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';
import 'package:http/http.dart' as http;
import 'package:latlong2/latlong.dart';
import '../../../core/theme/choppay_colors.dart';

class PickedDeliveryLocation {
  const PickedDeliveryLocation({
    required this.latitude,
    required this.longitude,
    required this.address,
  });

  final double latitude;
  final double longitude;
  final String address;
}

/// Interactive OpenStreetMap + Live GPS Delivery Pin Picker (no billing API key needed).
/// Defaults to Freetown, Sierra Leone (8.4657, -13.2317) and auto-locates the user via GPS.
class LocationPickerScreen extends StatefulWidget {
  const LocationPickerScreen({
    super.key,
    this.initialLatitude,
    this.initialLongitude,
  });

  final double? initialLatitude;
  final double? initialLongitude;

  @override
  State<LocationPickerScreen> createState() => _LocationPickerScreenState();
}

class _LocationPickerScreenState extends State<LocationPickerScreen> {
  final _mapCtrl = MapController();
  late LatLng _pin;
  String _resolvedAddress = 'Tap map or use Live GPS to pin your exact spot';
  bool _locating = false;
  bool _resolving = false;

  @override
  void initState() {
    super.initState();
    _pin = LatLng(
      widget.initialLatitude ?? 8.4657,
      widget.initialLongitude ?? -13.2317,
    );
    if (widget.initialLatitude != null && widget.initialLongitude != null) {
      _reverseGeocode(_pin);
    } else {
      _locateMe();
    }
  }

  Future<void> _locateMe() async {
    if (_locating) return;
    setState(() => _locating = true);
    try {
      final serviceEnabled = await Geolocator.isLocationServiceEnabled();
      if (!serviceEnabled) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('Enable GPS / Location Services on your phone to pin your live spot.'),
            ),
          );
        }
        return;
      }
      var perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) {
        perm = await Geolocator.requestPermission();
      }
      if (perm == LocationPermission.denied ||
          perm == LocationPermission.deniedForever) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('Location permission denied. You can still tap anywhere on the map to pin your address.'),
            ),
          );
        }
        return;
      }
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 12),
        ),
      );
      final target = LatLng(pos.latitude, pos.longitude);
      if (!mounted) return;
      setState(() => _pin = target);
      _mapCtrl.move(target, 16.5);
      await _reverseGeocode(target);
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Could not read GPS automatically — tap directly on the map to place your pin.'),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  Future<void> _reverseGeocode(LatLng point) async {
    setState(() => _resolving = true);
    try {
      final uri = Uri.parse(
        'https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${point.latitude}&lon=${point.longitude}&zoom=18&addressdetails=1',
      );
      final resp = await http.get(
        uri,
        headers: {'User-Agent': 'ChopPaySierraLeone/1.0'},
      ).timeout(const Duration(seconds: 8));
      if (resp.statusCode == 200) {
        final json = jsonDecode(resp.body) as Map<String, dynamic>;
        final display = (json['display_name'] ?? '').toString().trim();
        if (display.isNotEmpty && mounted) {
          // Keep it concise (first 3 segments)
          final parts = display.split(',').map((s) => s.trim()).where((s) => s.isNotEmpty).toList();
          setState(() {
            _resolvedAddress = parts.take(3).join(', ');
          });
          return;
        }
      }
      if (mounted) {
        setState(() {
          _resolvedAddress =
              'Pinned Location (${point.latitude.toStringAsFixed(5)}, ${point.longitude.toStringAsFixed(5)})';
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _resolvedAddress =
              'Pinned Location (${point.latitude.toStringAsFixed(5)}, ${point.longitude.toStringAsFixed(5)})';
        });
      }
    } finally {
      if (mounted) setState(() => _resolving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Pin Delivery Location'),
        actions: [
          TextButton.icon(
            onPressed: _locating ? null : _locateMe,
            icon: _locating
                ? const SizedBox(
                    width: 16,
                    height: 16,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.my_location_rounded, size: 18),
            label: const Text('My GPS'),
          ),
        ],
      ),
      body: Stack(
        children: [
          FlutterMap(
            mapController: _mapCtrl,
            options: MapOptions(
              initialCenter: _pin,
              initialZoom: 15.0,
              onTap: (_, latLng) {
                setState(() => _pin = latLng);
                _reverseGeocode(latLng);
              },
            ),
            children: [
              TileLayer(
                urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                userAgentPackageName: 'com.choppay.app',
              ),
              MarkerLayer(
                markers: [
                  Marker(
                    point: _pin,
                    width: 48,
                    height: 48,
                    child: const Icon(
                      Icons.location_pin,
                      color: ChopPayColors.primaryGreen,
                      size: 46,
                    ),
                  ),
                ],
              ),
            ],
          ),
          Positioned(
            left: 16,
            right: 16,
            bottom: 20,
            child: SafeArea(
              child: Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: ChopPayColors.white,
                  borderRadius: BorderRadius.circular(18),
                  boxShadow: [
                    BoxShadow(
                      color: Colors.black.withValues(alpha: 0.14),
                      blurRadius: 16,
                      offset: const Offset(0, 6),
                    ),
                  ],
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const Icon(Icons.gps_fixed_rounded,
                            color: ChopPayColors.primaryGreen, size: 20),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            _resolving
                                ? 'Finding street address...'
                                : _resolvedAddress,
                            style: const TextStyle(
                              fontWeight: FontWeight.w700,
                              fontSize: 14,
                            ),
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'GPS: ${_pin.latitude.toStringAsFixed(5)}, ${_pin.longitude.toStringAsFixed(5)} • Tap map to adjust pin',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                    const SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton.icon(
                        onPressed: () {
                          Navigator.pop(
                            context,
                            PickedDeliveryLocation(
                              latitude: _pin.latitude,
                              longitude: _pin.longitude,
                              address: _resolvedAddress,
                            ),
                          );
                        },
                        icon: const Icon(Icons.check_circle_outline_rounded),
                        label: const Text('Use This Pinned Location'),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
