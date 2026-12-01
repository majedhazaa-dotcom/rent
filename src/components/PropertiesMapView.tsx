import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LocateFixed, MapPin, Eye, Link2, Check, X, ShieldAlert } from 'lucide-react';
import { OPERATION_TYPES, PROPERTY_TYPE_MAP, FOLLOW_UP_STATUSES } from '../../shared/constants.js';
import { resolvePropertyCoordinates, haversineDistanceKm } from '../../shared/kuwaitCoordinates.js';

interface PropertiesMapViewProps {
  properties: any[];
  selectedIds?: number[];
  onToggleSelect?: (id: number) => void;
  onOpenProperty: (id: number) => void;
  onShareSelected?: (ids: number[]) => void;
}

export const PropertiesMapView: React.FC<PropertiesMapViewProps> = ({
  properties,
  selectedIds = [],
  onToggleSelect,
  onOpenProperty,
  onShareSelected,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);

  const [userLocation, setUserLocation] = useState<[number, number] | null>(null);
  const [radiusKm, setRadiusKm] = useState<number>(0); // 0 = all
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState('');
  const [activeProperty, setActiveProperty] = useState<any | null>(null);

  const filteredProperties = useMemo(() => {
    return properties
      .map((p) => {
        const resolved = resolvePropertyCoordinates(p);
        const dist = userLocation
          ? haversineDistanceKm(userLocation[0], userLocation[1], resolved.coords[0], resolved.coords[1])
          : null;
        return { ...p, _coords: resolved.coords, _isExact: resolved.isExact, _distanceKm: dist };
      })
      .filter((p) => (radiusKm > 0 && p._distanceKm !== null ? p._distanceKm <= radiusKm : true));
  }, [properties, userLocation, radiusKm]);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    const map = L.map(mapContainerRef.current, {
      center: [29.3117, 47.9783],
      zoom: 11,
      zoomControl: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 18,
    }).addTo(map);
    const layer = L.layerGroup().addTo(map);
    mapRef.current = map;
    markersLayerRef.current = layer;

    return () => {
      map.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    if (userLocation) {
      L.circleMarker(userLocation, {
        radius: 9,
        color: '#1d4ed8',
        fillColor: '#3b82f6',
        fillOpacity: 0.9,
        weight: 3,
      })
        .bindTooltip('موقعك الحالي', { direction: 'top' })
        .addTo(layer);

      if (radiusKm > 0) {
        L.circle(userLocation, {
          radius: radiusKm * 1000,
          color: '#10b981',
          fillColor: '#10b981',
          fillOpacity: 0.08,
          weight: 2,
          dashArray: '6 4',
        }).addTo(layer);
      }
    }

    const bounds: [number, number][] = [];

    filteredProperties.forEach((p) => {
      const [lat, lng] = p._coords;
      bounds.push([lat, lng]);

      const pulseStatus = p.pulse?.status;
      const color =
        p.followup_status === 'reserved'
          ? '#2563eb'
          : pulseStatus === 'stagnant'
            ? '#e11d48'
            : pulseStatus === 'medium'
              ? '#d97706'
              : '#059669';

      const typeLabel = PROPERTY_TYPE_MAP[p.property_type]?.label || p.property_type;
      const priceLabel = p.asking_price ? `${Number(p.asking_price).toLocaleString('en-US')} د.ك` : 'على السوم';

      const marker = L.circleMarker([lat, lng], {
        radius: activeProperty?.id === p.id ? 12 : 9,
        color: '#ffffff',
        fillColor: color,
        fillOpacity: 0.95,
        weight: 2.5,
      });

      marker.bindTooltip(`${typeLabel} • ${p.area} (${priceLabel})`, {
        direction: 'top',
        offset: [0, -6],
      });

      marker.on('click', () => {
        setActiveProperty(p);
      });

      marker.addTo(layer);
    });

    if (userLocation && radiusKm > 0) {
      map.setView(userLocation, radiusKm <= 1 ? 14 : radiusKm <= 3 ? 13 : 12);
    } else if (bounds.length > 0) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 13 });
    }
  }, [filteredProperties, userLocation, radiusKm, activeProperty?.id]);

  const handleNearby = () => {
    if (!navigator.geolocation) {
      setLocError('المتصفح لا يدعم تحديد الموقع الجغرافي');
      return;
    }
    setLocating(true);
    setLocError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation([pos.coords.latitude, pos.coords.longitude]);
        if (radiusKm === 0) setRadiusKm(3);
        setLocating(false);
      },
      () => {
        // Fallback to Kuwait City center for desktop/permission denial demo if needed
        setLocError('تعذر الوصول للموقع الدقيق — تم استخدام مركز مدينة الكويت كمرجع');
        setUserLocation([29.3375, 47.9783]);
        if (radiusKm === 0) setRadiusKm(5);
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  };

  return (
    <div className="space-y-3">
      {/* Map Controls & Legend */}
      <div className="bg-white border border-emerald-200 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={locating}
            onClick={handleNearby}
            className="bg-emerald-700 hover:bg-emerald-800 text-white px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
          >
            <LocateFixed className="w-4 h-4" />
            {locating ? 'جاري التحديد...' : 'عقارات بالقرب مني'}
          </button>

          {userLocation && (
            <div className="flex items-center gap-1 bg-emerald-50 border border-emerald-200 rounded-xl p-1">
              {[
                { val: 1, label: '1 كم' },
                { val: 3, label: '3 كم' },
                { val: 5, label: '5 كم' },
                { val: 0, label: 'الكل' },
              ].map((r) => (
                <button
                  key={r.val}
                  type="button"
                  onClick={() => setRadiusKm(r.val)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                    radiusKm === r.val ? 'bg-emerald-700 text-white' : 'text-emerald-900 hover:bg-emerald-100'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          )}

          <span className="text-xs font-bold text-slate-600">
            المعروض: <strong className="text-emerald-800">{filteredProperties.length}</strong> عقار
          </span>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-slate-600">
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-full bg-emerald-600 inline-block" /> نشط / متاح</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-full bg-amber-500 inline-block" /> متوسط</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-full bg-rose-600 inline-block" /> راكد (+30 يوم)</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-full bg-blue-600 inline-block" /> محجوز</span>
        </div>
      </div>

      {locError && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2 rounded-xl text-xs font-bold">
          {locError}
        </div>
      )}

      {/* Map + Quick Preview Card */}
      <div className="relative bg-white border border-emerald-200 rounded-2xl overflow-hidden shadow-sm">
        <div ref={mapContainerRef} className="w-full h-[460px] sm:h-[520px] z-0" />

        {activeProperty && (
          <div className="absolute bottom-4 right-4 left-4 sm:left-auto sm:w-96 z-[400] bg-white border-2 border-[#D4B48E] rounded-2xl p-4 shadow-2xl space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="bg-emerald-800 text-white text-[11px] font-extrabold px-2 py-0.5 rounded-md">
                    {activeProperty.property_code || 'عرض'}
                  </span>
                  <span className="text-xs font-extrabold text-slate-900">
                    {PROPERTY_TYPE_MAP[activeProperty.property_type]?.label} ({OPERATION_TYPES.find((o) => o.value === activeProperty.operation_type)?.label})
                  </span>
                </div>
                <div className="text-xs font-bold text-slate-600 mt-1 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-emerald-700" />
                  {activeProperty.governorate} — {activeProperty.area}
                  {activeProperty._distanceKm !== null && (
                    <span className="text-emerald-700 font-extrabold">
                      ({activeProperty._distanceKm.toFixed(1)} كم)
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveProperty(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeProperty.cover_image && (
              <img
                src={activeProperty.cover_image}
                alt=""
                className="w-full h-32 object-cover rounded-xl border border-slate-200"
              />
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-[#FBF9F5] p-2.5 rounded-xl border border-slate-200">
              <span>المساحة: <strong>{activeProperty.area_sqm ? `${activeProperty.area_sqm} م²` : '-'}</strong></span>
              <span className="font-extrabold text-emerald-800">
                {activeProperty.asking_price ? `${Number(activeProperty.asking_price).toLocaleString('en-US')} د.ك` : 'على السوم'}
              </span>
              <span className="text-[11px] text-slate-500">
                {FOLLOW_UP_STATUSES.find((s) => s.value === activeProperty.followup_status)?.label}
              </span>
            </div>

            {activeProperty.owner_details_hidden && (
              <div className="text-[10px] font-bold text-amber-800 bg-amber-50 px-2.5 py-1 rounded-lg flex items-center gap-1">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                بيانات المالك محجوبة وفق صلاحيات الخصوصية
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onOpenProperty(activeProperty.id)}
                className="flex-1 bg-emerald-700 hover:bg-emerald-800 text-white py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                فتح التفاصيل
              </button>
              {onToggleSelect && (
                <button
                  type="button"
                  onClick={() => {
                    if (!selectedIds.includes(activeProperty.id)) onToggleSelect(activeProperty.id);
                    if (onShareSelected) {
                      const next = selectedIds.includes(activeProperty.id) ? selectedIds : [...selectedIds, activeProperty.id];
                      onShareSelected(next);
                    }
                  }}
                  className="flex-1 bg-[#8D91AC] hover:bg-[#767a96] text-white py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1 cursor-pointer"
                >
                  {selectedIds.includes(activeProperty.id) ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                  إرسال للعميل
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
