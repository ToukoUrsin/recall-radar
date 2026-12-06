"""Map NHTSA component descriptions (complaints COMPDESC, recalls COMPNAME) to car zones shown on the 3D model."""
ZONES = [
    ('airbags', 'Airbags'), ('belts_seats', 'Seats & belts'), ('brakes', 'Brakes'), ('steering', 'Steering'),
    ('suspension', 'Suspension'), ('wheels_tires', 'Wheels & tires'), ('engine', 'Engine'), ('powertrain', 'Transmission & drive'),
    ('fuel_battery', 'Fuel & battery'), ('electrical', 'Electrical'), ('lights', 'Lights'), ('visibility', 'Windows, mirrors & wipers'),
    ('camera', 'Rear camera'), ('driver_assist', 'Driver assist & speed control'), ('body', 'Body, doors & latches'),
]
ZONE_NAME = dict(ZONES)

def zone(desc):
    if not isinstance(desc, str) or not desc: return None
    g = desc.upper().split(':')[0].strip()
    full = desc.upper()
    if g.startswith('AIR BAG'): return 'airbags'
    if g.startswith('SEAT') or g in ('CHILD SEAT',) or 'RESTRAINT' in g: return 'belts_seats'
    if 'BRAKE' in g or g.startswith('ELECTRONIC STABILITY') or g.startswith('TRACTION'): return 'brakes'
    if g.startswith('STEERING'): return 'steering'
    if g.startswith('SUSPENSION'): return 'suspension'
    if g.startswith('WHEEL') or g.startswith('TIRE'): return 'wheels_tires'
    if g.startswith('ENGINE'): return 'engine'
    if g.startswith('POWER TRAIN') or g.startswith('HYBRID'): return 'powertrain'
    if g.startswith('FUEL'): return 'fuel_battery'
    if g.startswith('ELECTRICAL'):
        if 'PROPULSION BATTERY' in full or 'HIGH VOLTAGE' in full or 'BATTERY:PROPULSION' in full: return 'fuel_battery'
        return 'electrical'
    if 'LIGHTING' in g: return 'lights'
    if g.startswith('VISIBILITY'): return 'visibility'
    if g.startswith('BACK OVER'): return 'camera'
    if g.startswith('FORWARD COLLISION') or g.startswith('LANE DEPARTURE') or g.startswith('VEHICLE SPEED CONTROL') or g.startswith('ADAPTIVE'): return 'driver_assist'
    if g.startswith('STRUCTURE') or g.startswith('LATCHES'): return 'body'
    return None
