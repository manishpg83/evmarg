[out:json][timeout:240];
way["highway"]["name"~"Sardar Patel Ring",i](22.85,72.4,23.2,72.75)->.ring;
(
 .ring;
 way(around.ring:30)["highway"~"^(secondary|tertiary)(_link)?$"];
 way["highway"~"^(motorway|trunk|primary)(_link)?$"](21.95,72.4,23.2,73.4);
);
out tags geom;
