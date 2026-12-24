[out:json][timeout:300];
area["ISO3166-2"="IN-GJ"][admin_level=4]->.g;
rel["boundary"="administrative"]["admin_level"="5"](area.g);
foreach->.d(
  .d out tags;
  .d map_to_area->.a;
  nwr["place"~"^(city|town|village|suburb|neighbourhood|quarter|locality|hamlet)$"]["name"](area.a);
  out ids;
);
