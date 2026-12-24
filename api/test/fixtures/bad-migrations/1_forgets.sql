-- Up Migration
CREATE TABLE kept (id int PRIMARY KEY);
CREATE TABLE dropped (id int PRIMARY KEY);

-- Down Migration
DROP TABLE dropped;
