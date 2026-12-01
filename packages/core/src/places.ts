import { haversineM, type LatLng } from "./geo";

/** Demo place directory used when no Google Maps key is configured. */
export interface Place extends LatLng {
  id: string;
  name: string;
  address: string;
}

export const DEMO_PLACES: Place[] = [
  { id: "lag-vi-eko", name: "Eko Hotel & Suites", address: "Adetokunbo Ademola St, Victoria Island, Lagos", lat: 6.4262, lng: 3.4238 },
  { id: "lag-vi-civic", name: "Civic Towers", address: "Ozumba Mbadiwe Ave, Victoria Island, Lagos", lat: 6.434, lng: 3.425 },
  { id: "lag-lekki-palms", name: "The Palms Shopping Mall", address: "Lekki-Epe Expressway, Lekki, Lagos", lat: 6.4352, lng: 3.451 },
  { id: "lag-lekki-admiralty", name: "Admiralty Way", address: "Lekki Phase 1, Lagos", lat: 6.4474, lng: 3.472 },
  { id: "lag-lcc", name: "Lekki Conservation Centre", address: "Lekki-Epe Expressway, Lagos", lat: 6.441, lng: 3.535 },
  { id: "lag-ikeja-mall", name: "Ikeja City Mall", address: "Obafemi Awolowo Way, Ikeja, Lagos", lat: 6.6142, lng: 3.3577 },
  { id: "lag-airport", name: "Murtala Muhammed International Airport", address: "Ikeja, Lagos", lat: 6.5774, lng: 3.3212 },
  { id: "lag-allen", name: "Allen Avenue Roundabout", address: "Allen Avenue, Ikeja, Lagos", lat: 6.6018, lng: 3.3515 },
  { id: "lag-unilag", name: "University of Lagos", address: "Akoka, Yaba, Lagos", lat: 6.5158, lng: 3.3896 },
  { id: "lag-yabatech", name: "Yaba College of Technology", address: "Herbert Macaulay Way, Yaba, Lagos", lat: 6.518, lng: 3.374 },
  { id: "lag-theatre", name: "National Theatre", address: "Iganmu, Lagos", lat: 6.476, lng: 3.371 },
  { id: "lag-tbs", name: "Tafawa Balewa Square", address: "Lagos Island, Lagos", lat: 6.4472, lng: 3.4004 },
  { id: "lag-surulere", name: "Teslim Balogun Stadium", address: "Surulere, Lagos", lat: 6.4985, lng: 3.3634 },
  { id: "lag-ikoyi", name: "Ikoyi Club 1938", address: "Ikoyi, Lagos", lat: 6.4524, lng: 3.4372 },
  { id: "lag-marina", name: "Marina", address: "Lagos Island, Lagos", lat: 6.4505, lng: 3.391 },
  { id: "abj-wuse", name: "Wuse 2 Market Area", address: "Wuse 2, Abuja", lat: 9.0579, lng: 7.4951 },
  { id: "abj-jabi", name: "Jabi Lake Mall", address: "Jabi, Abuja", lat: 9.0765, lng: 7.4232 },
  { id: "abj-airport", name: "Nnamdi Azikiwe International Airport", address: "Airport Road, Abuja", lat: 9.0068, lng: 7.2632 },
  { id: "abj-central", name: "Central Business District", address: "Abuja", lat: 9.0567, lng: 7.4914 },
  { id: "abj-maitama", name: "Maitama", address: "Maitama, Abuja", lat: 9.0882, lng: 7.4934 },
];

export function searchDemoPlaces(query: string, near?: LatLng, limit = 8): Place[] {
  const q = query.trim().toLowerCase();
  const matches = DEMO_PLACES.filter((p) => !q || p.name.toLowerCase().includes(q) || p.address.toLowerCase().includes(q));
  if (near) matches.sort((a, b) => haversineM(near, a) - haversineM(near, b));
  return matches.slice(0, limit);
}
