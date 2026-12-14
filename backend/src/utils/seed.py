from sqlalchemy.orm import Session

from src.models.entities import MapConfig

SEED_MAPS: list[dict] = [
    {
        "id": 1,
        "name": "Small Harbor",
        "unlock_cost": 0,
        "max_crew": 50,
        "free_initial_crew": 10,
        "loot_per_pirate_per_day": 15,
        "base_pirate_cost": 600,
        "base_hold": 125,
        "base_hold_upgrade_cost": 1000,
        "daily_withdraw_limit_usd": 1,
    },
    {
        "id": 2,
        "name": "Skull Island",
        "unlock_cost": 15_000,
        "max_crew": 150,
        "free_initial_crew": 0,
        "loot_per_pirate_per_day": 40,
        "base_pirate_cost": 1200,
        "base_hold": 1_000,
        "base_hold_upgrade_cost": 6000,
        "daily_withdraw_limit_usd": 2,
    },
    {
        "id": 3,
        "name": "Tortuga Port",
        "unlock_cost": 50_000,
        "max_crew": 300,
        "free_initial_crew": 0,
        "loot_per_pirate_per_day": 85,
        "base_pirate_cost": 2000,
        "base_hold": 4_250,
        "base_hold_upgrade_cost": 20000,
        "daily_withdraw_limit_usd": 5,
    },
    {
        "id": 4,
        "name": "Kraken Bay",
        "unlock_cost": 150_000,
        "max_crew": 600,
        "free_initial_crew": 0,
        "loot_per_pirate_per_day": 150,
        "base_pirate_cost": 3200,
        "base_hold": 15_000,
        "base_hold_upgrade_cost": 70000,
        "daily_withdraw_limit_usd": 10,
    },
    {
        "id": 5,
        "name": "Ghost Fleet",
        "unlock_cost": 400_000,
        "max_crew": 1_200,
        "free_initial_crew": 0,
        "loot_per_pirate_per_day": 250,
        "base_pirate_cost": 4800,
        "base_hold": 37_500,
        "base_hold_upgrade_cost": 220000,
        "daily_withdraw_limit_usd": 15,
    },
    {
        "id": 6,
        "name": "El Dorado",
        "unlock_cost": 1_000_000,
        "max_crew": 2_500,
        "free_initial_crew": 0,
        "loot_per_pirate_per_day": 400,
        "base_pirate_cost": 7200,
        "base_hold": 125_000,
        "base_hold_upgrade_cost": 750000,
        "daily_withdraw_limit_usd": 25,
    },
]


def seed_maps(db: Session) -> None:
    """Idempotently seed or synchronize the 6 Pirate Fleet maps."""
    existing = {m.id: m for m in db.query(MapConfig).all()}
    for item in SEED_MAPS:
        row = existing.get(item["id"])
        if row is None:
            db.add(MapConfig(**item))
        else:
            for key, value in item.items():
                setattr(row, key, value)
    db.commit()
