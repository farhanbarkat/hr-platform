import { useEffect, useState } from 'react';
import L from 'leaflet';
import {
  Circle,
  MapContainer,
  Marker,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import 'leaflet/dist/leaflet.css';

const DEFAULT_CENTER = [31.5204, 74.3587];

L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

const MapViewport = ({ center }) => {
  const map = useMap();

  useEffect(() => {
    map.setView(center, map.getZoom(), { animate: true });
  }, [center, map]);

  return null;
};

const MapClickHandler = ({ onChange }) => {
  useMapEvents({
    click: ({ latlng }) => onChange([latlng.lat, latlng.lng]),
  });

  return null;
};

export default function WorksiteMapPicker({ latitude, longitude, radius, onChange, idPrefix = 'worksite' }) {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');
  const numericLatitude = latitude === '' || latitude === null || latitude === undefined ? NaN : Number(latitude);
  const numericLongitude = longitude === '' || longitude === null || longitude === undefined ? NaN : Number(longitude);
  const hasPin = Number.isFinite(numericLatitude) && Number.isFinite(numericLongitude);
  const center = [
    hasPin ? numericLatitude : DEFAULT_CENTER[0],
    hasPin ? numericLongitude : DEFAULT_CENTER[1],
  ];
  const numericRadius = Number(radius);

  const handleSearch = async (event) => {
    event.preventDefault();
    const query = searchQuery.trim();
    if (!query) return;

    try {
      setSearching(true);
      setLocationMessage('');
      const response = await fetch(
        `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=pk&q=${encodeURIComponent(query)}`,
        { headers: { Accept: 'application/json' } }
      );
      if (!response.ok) throw new Error('Search request failed.');
      const results = await response.json();
      setSearchResults(Array.isArray(results) ? results : []);
      if (!results.length) setLocationMessage('No locations found. Try a nearby landmark or full address.');
    } catch (error) {
      console.error('Map search failed. Try a more specific office address.', error);
      setSearchResults([]);
      setLocationMessage('Location search is unavailable right now.');
    } finally {
      setSearching(false);
    }
  };

  const handleSelectSearchResult = (result) => {
    onChange([Number(result.lat), Number(result.lon)]);
    setSearchQuery(result.display_name);
    setSearchResults([]);
    setLocationMessage('Location selected. Drag the pin for finer placement.');
  };

  const handleUseDeviceLocation = () => {
    if (!navigator.geolocation) {
      setLocationMessage('Device location is not supported by this browser.');
      return;
    }

    setLocating(true);
    setLocationMessage('Requesting your device location...');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        onChange([coords.latitude, coords.longitude]);
        setLocationMessage('Device location selected. Drag the pin for finer placement.');
        setLocating(false);
      },
      (error) => {
        const message = error.code === error.PERMISSION_DENIED
          ? 'Location permission was denied. You can search for the office instead.'
          : 'Your location could not be read. Search for the office instead.';
        setLocationMessage(message);
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  return (
    <div className="overflow-hidden rounded-lg border border-[#E4E7EC] bg-[#F2F4F7]">
      <div className="space-y-2 border-b border-[#E4E7EC] bg-white p-3">
        <form onSubmit={handleSearch} className="flex flex-col gap-2 sm:flex-row">
          <label htmlFor={`${idPrefix}-map-search`} className="sr-only">Search for a worksite location</label>
          <input
            id={`${idPrefix}-map-search`}
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search city, building, or office address"
            className="min-w-0 flex-1 rounded border border-[#E4E7EC] bg-[#F8FAFC] px-3 py-2 text-xs text-[#101828] outline-none focus:border-[#1570EF]"
          />
          <button
            type="submit"
            disabled={searching || !searchQuery.trim()}
            className="rounded border border-[#E4E7EC] bg-[#F8FAFC] px-3 py-2 text-xs font-mono font-semibold text-[#101828] transition-colors hover:bg-[#F2F4F7] disabled:opacity-50"
          >
            {searching ? 'Searching...' : 'Search location'}
          </button>
          <button
            type="button"
            onClick={handleUseDeviceLocation}
            disabled={locating}
            className="rounded bg-[#101828] px-3 py-2 text-xs font-mono font-semibold text-white transition-colors hover:bg-[#101828] disabled:opacity-50"
          >
            {locating ? 'Locating...' : 'Use my location'}
          </button>
        </form>

        {searchResults.length > 0 && (
          <div className="space-y-1 rounded border border-[#E4E7EC] bg-[#F8FAFC] p-1">
            {searchResults.map((result) => (
              <button
                key={result.place_id}
                type="button"
                onClick={() => handleSelectSearchResult(result)}
                className="block w-full rounded px-2 py-1.5 text-left text-[11px] text-[#475467] transition-colors hover:bg-[#F2F4F7] hover:text-[#101828]"
              >
                {result.display_name}
              </button>
            ))}
          </div>
        )}
        {locationMessage && <p className="text-[10.5px] text-[#475467]">{locationMessage}</p>}
      </div>
      <MapContainer
        center={center}
        zoom={16}
        scrollWheelZoom
        className="h-90 w-full"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <MapViewport center={center} />
        <MapClickHandler onChange={onChange} />
        {hasPin && (
          <>
            <Marker
              position={center}
              draggable
              eventHandlers={{
                dragend: (event) => {
                  const marker = event.target;
                  const position = marker.getLatLng();
                  onChange([position.lat, position.lng]);
                },
              }}
            />
            <Circle
              center={center}
              radius={Number.isFinite(numericRadius) ? numericRadius : 150}
              pathOptions={{
                color: '#1570EF',
                fillColor: '#F5A623',
                fillOpacity: 0.18,
                weight: 2,
              }}
            />
          </>
        )}
      </MapContainer>
      <div className="flex items-center justify-between gap-3 border-t border-[#E4E7EC] bg-white px-3 py-2 text-[10px] font-mono text-[#475467]">
        <span>{hasPin ? 'Click the map or drag the pin to set the office location.' : 'No office pin saved yet. Click the map to place one.'}</span>
        <span className="whitespace-nowrap text-[#1570EF]">{Math.round(Number.isFinite(numericRadius) ? numericRadius : 150)}m boundary</span>
      </div>
    </div>
  );
}