export interface USStateInfo {
  fips: string;
  code: string;
  name: string;
  lat: number;
  lng: number;
  region: 'West' | 'Midwest' | 'South' | 'Northeast';
}

export const US_STATES: USStateInfo[] = [
  { fips: '01', code: 'AL', name: 'Alabama', lat: 32.806671, lng: -86.79113, region: 'South' },
  { fips: '02', code: 'AK', name: 'Alaska', lat: 61.370716, lng: -152.404419, region: 'West' },
  { fips: '04', code: 'AZ', name: 'Arizona', lat: 33.729759, lng: -111.431221, region: 'West' },
  { fips: '05', code: 'AR', name: 'Arkansas', lat: 34.969704, lng: -92.373123, region: 'South' },
  { fips: '06', code: 'CA', name: 'California', lat: 36.116203, lng: -119.681564, region: 'West' },
  { fips: '08', code: 'CO', name: 'Colorado', lat: 39.059811, lng: -105.311104, region: 'West' },
  { fips: '09', code: 'CT', name: 'Connecticut', lat: 41.597782, lng: -72.755371, region: 'Northeast' },
  { fips: '10', code: 'DE', name: 'Delaware', lat: 39.318523, lng: -75.507141, region: 'South' },
  { fips: '11', code: 'DC', name: 'District of Columbia', lat: 38.897438, lng: -77.026817, region: 'South' },
  { fips: '12', code: 'FL', name: 'Florida', lat: 27.766279, lng: -81.686783, region: 'South' },
  { fips: '13', code: 'GA', name: 'Georgia', lat: 33.040619, lng: -83.643074, region: 'South' },
  { fips: '15', code: 'HI', name: 'Hawaii', lat: 21.094318, lng: -157.498337, region: 'West' },
  { fips: '16', code: 'ID', name: 'Idaho', lat: 44.240459, lng: -114.478828, region: 'West' },
  { fips: '17', code: 'IL', name: 'Illinois', lat: 40.349457, lng: -88.986137, region: 'Midwest' },
  { fips: '18', code: 'IN', name: 'Indiana', lat: 39.849426, lng: -86.258278, region: 'Midwest' },
  { fips: '19', code: 'IA', name: 'Iowa', lat: 42.011539, lng: -93.210526, region: 'Midwest' },
  { fips: '20', code: 'KS', name: 'Kansas', lat: 38.5266, lng: -96.726486, region: 'Midwest' },
  { fips: '21', code: 'KY', name: 'Kentucky', lat: 37.66814, lng: -84.670067, region: 'South' },
  { fips: '22', code: 'LA', name: 'Louisiana', lat: 31.169546, lng: -91.867805, region: 'South' },
  { fips: '23', code: 'ME', name: 'Maine', lat: 44.693947, lng: -69.381927, region: 'Northeast' },
  { fips: '24', code: 'MD', name: 'Maryland', lat: 39.063946, lng: -76.802101, region: 'South' },
  { fips: '25', code: 'MA', name: 'Massachusetts', lat: 42.230171, lng: -71.530106, region: 'Northeast' },
  { fips: '26', code: 'MI', name: 'Michigan', lat: 43.326618, lng: -84.536095, region: 'Midwest' },
  { fips: '27', code: 'MN', name: 'Minnesota', lat: 45.694454, lng: -93.900192, region: 'Midwest' },
  { fips: '28', code: 'MS', name: 'Mississippi', lat: 32.741646, lng: -89.678696, region: 'South' },
  { fips: '29', code: 'MO', name: 'Missouri', lat: 38.456085, lng: -92.288368, region: 'Midwest' },
  { fips: '30', code: 'MT', name: 'Montana', lat: 46.921925, lng: -110.454353, region: 'West' },
  { fips: '31', code: 'NE', name: 'Nebraska', lat: 41.12537, lng: -98.268082, region: 'Midwest' },
  { fips: '32', code: 'NV', name: 'Nevada', lat: 38.313515, lng: -117.055374, region: 'West' },
  { fips: '33', code: 'NH', name: 'New Hampshire', lat: 43.452492, lng: -71.563896, region: 'Northeast' },
  { fips: '34', code: 'NJ', name: 'New Jersey', lat: 40.298904, lng: -74.521011, region: 'Northeast' },
  { fips: '35', code: 'NM', name: 'New Mexico', lat: 34.840515, lng: -106.248482, region: 'West' },
  { fips: '36', code: 'NY', name: 'New York', lat: 42.165726, lng: -74.948051, region: 'Northeast' },
  { fips: '37', code: 'NC', name: 'North Carolina', lat: 35.630066, lng: -79.806419, region: 'South' },
  { fips: '38', code: 'ND', name: 'North Dakota', lat: 47.528912, lng: -99.784012, region: 'Midwest' },
  { fips: '39', code: 'OH', name: 'Ohio', lat: 40.388783, lng: -82.764915, region: 'Midwest' },
  { fips: '40', code: 'OK', name: 'Oklahoma', lat: 35.565342, lng: -96.928917, region: 'South' },
  { fips: '41', code: 'OR', name: 'Oregon', lat: 44.572021, lng: -122.070938, region: 'West' },
  { fips: '42', code: 'PA', name: 'Pennsylvania', lat: 40.590752, lng: -77.209755, region: 'Northeast' },
  { fips: '44', code: 'RI', name: 'Rhode Island', lat: 41.680893, lng: -71.51178, region: 'Northeast' },
  { fips: '45', code: 'SC', name: 'South Carolina', lat: 33.856892, lng: -80.945007, region: 'South' },
  { fips: '46', code: 'SD', name: 'South Dakota', lat: 44.299782, lng: -99.438828, region: 'Midwest' },
  { fips: '47', code: 'TN', name: 'Tennessee', lat: 35.747845, lng: -86.692345, region: 'South' },
  { fips: '48', code: 'TX', name: 'Texas', lat: 31.054487, lng: -97.563461, region: 'South' },
  { fips: '49', code: 'UT', name: 'Utah', lat: 40.150032, lng: -111.862434, region: 'West' },
  { fips: '50', code: 'VT', name: 'Vermont', lat: 44.045876, lng: -72.710686, region: 'Northeast' },
  { fips: '51', code: 'VA', name: 'Virginia', lat: 37.769337, lng: -78.169968, region: 'South' },
  { fips: '53', code: 'WA', name: 'Washington', lat: 47.400902, lng: -121.490494, region: 'West' },
  { fips: '54', code: 'WV', name: 'West Virginia', lat: 38.491226, lng: -80.954453, region: 'South' },
  { fips: '55', code: 'WI', name: 'Wisconsin', lat: 44.268543, lng: -89.616508, region: 'Midwest' },
  { fips: '56', code: 'WY', name: 'Wyoming', lat: 42.755966, lng: -107.30249, region: 'West' },
];

export const STATE_BY_CODE: Record<string, USStateInfo> = Object.fromEntries(
  US_STATES.map((s) => [s.code, s])
);

export const STATE_BY_FIPS: Record<string, USStateInfo> = Object.fromEntries(
  US_STATES.map((s) => [s.fips, s])
);

export const STATE_BY_NAME: Record<string, USStateInfo> = Object.fromEntries(
  US_STATES.map((s) => [s.name.toLowerCase(), s])
);
