import React, { useEffect, useState } from 'react';
import {
  Map as MapIcon, MapPin, Home, Building2, Building, DoorOpen, Store, Briefcase, Factory, Layers, Landmark, Waves,
} from 'lucide-react';
import { PROPERTY_TYPES } from '../../shared/constants.js';
import { apiFetch } from '../api/client';

/** Central icon map for property types (shared by the property entry and client request screens). */
export const TYPE_ICON_MAP: Record<string, React.ReactNode> = {
  Map: <MapIcon className="w-5 h-5" />,
  MapPin: <MapPin className="w-5 h-5" />,
  Home: <Home className="w-5 h-5" />,
  Building2: <Building2 className="w-5 h-5" />,
  Building: <Building className="w-5 h-5" />,
  DoorOpen: <DoorOpen className="w-5 h-5" />,
  Store: <Store className="w-5 h-5" />,
  Briefcase: <Briefcase className="w-5 h-5" />,
  Factory: <Factory className="w-5 h-5" />,
  Layers: <Layers className="w-5 h-5" />,
  Landmark: <Landmark className="w-5 h-5" />,
  Waves: <Waves className="w-5 h-5" />,
};

const FALLBACK_ICONS: Record<string, string> = {
  land: 'Map', villa: 'Home', chalet: 'Waves', investment_building: 'Building2', commercial_complex: 'Building',
  ownership_apartment: 'DoorOpen', shop: 'Store', office: 'Briefcase',
};

export interface PropertyTypeCard {
  value: string;
  label: string;
  code: string;
  icon_name: string;
  is_system: boolean;
}

/** Active property types in the approved central order (settings → property_types table). */
export function usePropertyTypes(): PropertyTypeCard[] {
  const [types, setTypes] = useState<PropertyTypeCard[]>(
    PROPERTY_TYPES.map((t: any) => ({ value: t.value, label: t.label, code: t.code, icon_name: FALLBACK_ICONS[t.value] || 'Building2', is_system: true }))
  );
  useEffect(() => {
    apiFetch('/api/reports/property-types')
      .then((rows: any[]) => {
        if (Array.isArray(rows) && rows.length > 0) {
          setTypes(rows.map((pt) => ({
            value: pt.value_key || pt.code,
            label: pt.name,
            code: pt.code,
            icon_name: pt.icon_name || 'Building2',
            is_system: Boolean(pt.is_system),
          })));
        }
      })
      .catch(() => {});
  }, []);
  return types;
}
