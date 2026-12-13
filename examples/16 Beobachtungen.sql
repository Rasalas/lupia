CREATE TABLE standort (id INT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE team (id INT PRIMARY KEY, name TEXT);
CREATE TABLE messung (id INT PRIMARY KEY, zeit TIME, notiz TEXT, temperatur DECIMAL(6,2), wind INT, wolken INT, mond INT, sicht INT, bild BOOLEAN, temperatur_min INT, temperatur_max INT, team_id INT, ort INT);
ALTER TABLE messung ADD CONSTRAINT fk1 FOREIGN KEY (ort) REFERENCES standort(id), ADD CONSTRAINT fk2 FOREIGN KEY(team_id) REFERENCES team(id);
INSERT INTO standort VALUES (1,'Bootshaus'),(2,'Steg');
INSERT INTO team VALUES (1,'Nordlicht'),(2,'Abendstern');
INSERT INTO messung VALUES
  (10,'19:00','Dämmerung',16.3,4,12,24,18,TRUE,15,18,1,1),
  (11,'22:00','Sternklar',12.5,2,0,31,26,FALSE,12,14,2,2);
