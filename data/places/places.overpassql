[out:json][timeout:180];
area["ISO3166-2"="IN-GJ"][admin_level=4]->.g;
(
 nwr["place"~"^(city|town|village|suburb|neighbourhood|quarter|locality|hamlet)$"]["name"](area.g);
);
out center tags;
