-- A member email only needs to be unique inside its own gym.
DROP INDEX "goers_email_key";
CREATE UNIQUE INDEX "goers_gym_id_email_key" ON "goers"("gym_id", "email");
