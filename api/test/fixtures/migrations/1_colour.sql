-- Up Migration
CREATE TYPE mood AS ENUM ('calm', 'busy');
CREATE TABLE colour (id int PRIMARY KEY, name text NOT NULL, mood mood);

-- Down Migration
DROP TABLE colour;
DROP TYPE mood;
