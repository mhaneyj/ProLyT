-- The Wednesday gym is CrossFit Anywhere, 4420 Granite Drive, Rocklin (not Anytime Fitness).
update program_locations set name = 'CrossFit Anywhere', address = '4420 Granite Drive, Rocklin, CA 95677'
where kind = 'gym' and name = 'Anytime Fitness Rocklin';
