import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import jwt from 'jsonwebtoken'
import bcrypt from 'bcryptjs'
import pg from 'pg'

const { Pool } = pg
const app = express()
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
})
const JWT_SECRET = process.env.JWT_SECRET
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL env variable is required')
if (!JWT_SECRET) throw new Error('JWT_SECRET env variable is required')

app.use(cors())
app.use(express.json({ limit: '10mb' }))

async function initDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schools(id SERIAL PRIMARY KEY,name TEXT NOT NULL,address TEXT,phone TEXT,created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS users(id SERIAL PRIMARY KEY,login TEXT UNIQUE NOT NULL,password_hash TEXT NOT NULL,full_name TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('admin','teacher','student','parent','staff')),status TEXT NOT NULL DEFAULT 'active',school_id INTEGER REFERENCES schools(id),phone TEXT,email TEXT,created_at TIMESTAMPTZ DEFAULT NOW(),updated_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS classes(id SERIAL PRIMARY KEY,school_id INTEGER REFERENCES schools(id),name TEXT NOT NULL,grade INTEGER,academic_year TEXT,homeroom_teacher_id INTEGER REFERENCES users(id),created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS subjects(id SERIAL PRIMARY KEY,school_id INTEGER REFERENCES schools(id),name TEXT NOT NULL,code TEXT,created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS students(id SERIAL PRIMARY KEY,user_id INTEGER UNIQUE REFERENCES users(id),school_id INTEGER REFERENCES schools(id),class_id INTEGER REFERENCES classes(id),student_code TEXT UNIQUE,date_of_birth DATE,gender TEXT,address TEXT,created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS parent_links(id SERIAL PRIMARY KEY,parent_id INTEGER REFERENCES users(id),student_id INTEGER REFERENCES students(id),relation TEXT,UNIQUE(parent_id,student_id));
    CREATE TABLE IF NOT EXISTS timetable(id SERIAL PRIMARY KEY,class_id INTEGER REFERENCES classes(id),subject_id INTEGER REFERENCES subjects(id),teacher_id INTEGER REFERENCES users(id),day_of_week INTEGER CHECK(day_of_week BETWEEN 1 AND 7),lesson_number INTEGER,starts_at TIME,ends_at TIME,room TEXT);
    CREATE TABLE IF NOT EXISTS assignments(id SERIAL PRIMARY KEY,school_id INTEGER REFERENCES schools(id),class_id INTEGER REFERENCES classes(id),subject_id INTEGER REFERENCES subjects(id),teacher_id INTEGER REFERENCES users(id),title TEXT NOT NULL,description TEXT,due_at TIMESTAMPTZ,max_score INTEGER DEFAULT 100,status TEXT DEFAULT 'active',created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS submissions(id SERIAL PRIMARY KEY,assignment_id INTEGER REFERENCES assignments(id),student_id INTEGER REFERENCES students(id),content TEXT,file_url TEXT,submitted_at TIMESTAMPTZ,score NUMERIC,feedback TEXT,status TEXT DEFAULT 'submitted',UNIQUE(assignment_id,student_id));
    CREATE TABLE IF NOT EXISTS grades(id SERIAL PRIMARY KEY,school_id INTEGER REFERENCES schools(id),class_id INTEGER REFERENCES classes(id),subject_id INTEGER REFERENCES subjects(id),teacher_id INTEGER REFERENCES users(id),student_id INTEGER REFERENCES students(id),grade_date DATE NOT NULL DEFAULT CURRENT_DATE,grade INTEGER CHECK(grade BETWEEN 1 AND 5),comment TEXT,grading_type TEXT DEFAULT 'lesson',created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS attendance(id SERIAL PRIMARY KEY,class_id INTEGER REFERENCES classes(id),subject_id INTEGER REFERENCES subjects(id),student_id INTEGER REFERENCES students(id),attendance_date DATE NOT NULL,status TEXT NOT NULL CHECK(status IN ('present','absent','late','excused')),reason TEXT,marked_by INTEGER REFERENCES users(id),UNIQUE(class_id,subject_id,student_id,attendance_date));
    CREATE TABLE IF NOT EXISTS announcements(id SERIAL PRIMARY KEY,school_id INTEGER REFERENCES schools(id),author_id INTEGER REFERENCES users(id),title TEXT NOT NULL,body TEXT NOT NULL,audience TEXT DEFAULT 'all',published_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS messages(id SERIAL PRIMARY KEY,sender_id INTEGER REFERENCES users(id),receiver_id INTEGER REFERENCES users(id),subject TEXT,body TEXT NOT NULL,read_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS applications(id SERIAL PRIMARY KEY,school_id INTEGER REFERENCES schools(id),applicant_id INTEGER REFERENCES users(id),type TEXT NOT NULL,title TEXT NOT NULL,body TEXT,status TEXT DEFAULT 'pending',response TEXT,created_at TIMESTAMPTZ DEFAULT NOW(),updated_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS notifications(id SERIAL PRIMARY KEY,user_id INTEGER REFERENCES users(id),title TEXT NOT NULL,body TEXT,type TEXT DEFAULT 'info',read_at TIMESTAMPTZ,created_at TIMESTAMPTZ DEFAULT NOW());
    CREATE TABLE IF NOT EXISTS audit_logs(id SERIAL PRIMARY KEY,actor_id INTEGER REFERENCES users(id),action TEXT NOT NULL,entity TEXT,entity_id INTEGER,details JSONB,ip TEXT,created_at TIMESTAMPTZ DEFAULT NOW());
  `)

  let schoolId
  const school = await pool.query('SELECT id FROM schools LIMIT 1')
  if (school.rows.length) schoolId = school.rows[0].id
  else schoolId = (await pool.query('INSERT INTO schools(name,address,phone) VALUES($1,$2,$3) RETURNING id', ['Maktab', '', ''])).rows[0].id

  const adminLogin = process.env.ADMIN_LOGIN
  const adminPassword = process.env.ADMIN_PASSWORD
  if (!adminLogin || !adminPassword) throw new Error('ADMIN_LOGIN and ADMIN_PASSWORD env variables are required')
  const existing = await pool.query('SELECT id FROM users WHERE login=$1', [adminLogin])
  const hash = await bcrypt.hash(adminPassword, 12)
  if (!existing.rows.length)
    await pool.query('INSERT INTO users(login,password_hash,full_name,role,school_id) VALUES($1,$2,$3,$4,$5)', [adminLogin, hash, 'Tizim administratori', 'admin', schoolId])
}

function sign(user) {
  return jwt.sign({ id: user.id, role: user.role, schoolId: user.school_id }, JWT_SECRET, { expiresIn: '12h' })
}

function auth(req, res, next) {
  const header = req.headers.authorization || ''
  if (!header.startsWith('Bearer ')) return res.status(401).json({ error: 'Avtorizatsiya talab qilinadi' })
  jwt.verify(header.slice(7), JWT_SECRET, async (error, payload) => {
    if (error) return res.status(401).json({ error: 'Sessiya muddati tugagan yoki noto‘g‘ri' })
    try {
      const result = await pool.query('SELECT id,role,status,school_id FROM users WHERE id=$1', [payload.id])
      const current = result.rows[0]
      if (!current || current.status !== 'active') return res.status(401).json({ error: 'Hisob faol emas' })
      req.user = { id: current.id, role: current.role, schoolId: current.school_id }
      next()
    } catch {
      res.status(500).json({ error: 'Autentifikatsiya tekshirilmadi' })
    }
  })
}

function role(...roles) {
  return (req, res, next) => roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Ruxsat yo‘q' })
}

async function audit(req, action, entity, entityId, details) {
  await pool.query('INSERT INTO audit_logs(actor_id,action,entity,entity_id,details,ip) VALUES($1,$2,$3,$4,$5,$6)',
    [req.user?.id || null, action, entity, entityId, details ? JSON.stringify(details) : null, req.ip])
}

async function ownedEntity(table, id, schoolId) {
  const allowed = new Set(['classes','subjects','users','students'])
  if (!allowed.has(table) || !id) return true
  const r = await pool.query(`SELECT id FROM ${table} WHERE id=$1 AND school_id=$2`, [id, schoolId])
  return r.rows.length > 0
}

app.post('/api/auth/login', async (req, res) => {
  const { login, password } = req.body
  if (!login || !password) return res.status(400).json({ error: 'Login va parol talab qilinadi' })
  const result = await pool.query('SELECT * FROM users WHERE lower(login)=lower($1)', [login.trim()])
  const user = result.rows[0]
  if (!user || user.status !== 'active' || !(await bcrypt.compare(password, user.password_hash)))
    return res.status(401).json({ error: 'Login yoki parol noto‘g‘ri' })
  await audit({ user: { id: user.id }, ip: req.ip }, 'login', 'users', user.id)
  res.json({ token: sign(user), user: { id: user.id, login: user.login, fullName: user.full_name, role: user.role, schoolId: user.school_id } })
})

app.get('/api/auth/me', auth, async (req, res) => {
  const r = await pool.query('SELECT id,login,full_name,role,status,school_id,phone,email FROM users WHERE id=$1', [req.user.id])
  if (!r.rows.length) return res.status(404).json({ error: 'Foydalanuvchi topilmadi' })
  res.json(r.rows[0])
})

app.get('/api/dashboard', auth, async (req, res) => {
  const sid = req.user.schoolId
  const queries = [
    pool.query('SELECT count(*)::int value FROM users WHERE school_id=$1',[sid]),
    pool.query('SELECT count(*)::int value FROM users WHERE school_id=$1 AND role=$2',[sid,'teacher']),
    pool.query('SELECT count(*)::int value FROM students WHERE school_id=$1',[sid]),
    pool.query('SELECT count(*)::int value FROM classes WHERE school_id=$1',[sid]),
    pool.query("SELECT count(*)::int value FROM applications WHERE school_id=$1 AND status='pending'",[sid]),
    pool.query("SELECT count(*)::int value FROM attendance a JOIN classes c ON c.id=a.class_id WHERE a.status='absent' AND a.attendance_date=CURRENT_DATE AND c.school_id=$1",[sid]),
  ]
  const [users, teachers, students, classes, pending, absent] = await Promise.all(queries)
  res.json({ users:users.rows[0].value, teachers:teachers.rows[0].value, students:students.rows[0].value, classes:classes.rows[0].value, pendingApplications:pending.rows[0].value, absentToday:absent.rows[0].value })
})

app.get('/api/users', auth, role('admin','staff'), async (req, res) => {
  const { role: wantedRole, status, search } = req.query
  const values=[req.user.schoolId], filters=['u.school_id=$1']
  if(wantedRole){values.push(wantedRole);filters.push(`u.role=$${values.length}`)}
  if(status){values.push(status);filters.push(`u.status=$${values.length}`)}
  if(search){values.push(`%${search}%`);filters.push(`(u.full_name ILIKE $${values.length} OR u.login ILIKE $${values.length})`)}
  const r=await pool.query(`SELECT u.id,u.login,u.full_name,u.role,u.status,u.phone,u.email,u.created_at FROM users u WHERE ${filters.join(' AND ')} ORDER BY u.full_name`,values)
  res.json(r.rows)
})

app.post('/api/users', auth, role('admin'), async (req,res)=>{
  const {login,password,fullName,role:wantedRole,phone,email}=req.body
  if(!login||!password||!fullName||!wantedRole)return res.status(400).json({error:'Majburiy maydonlar to‘ldirilmagan'})
  if(!['admin','teacher','student','parent','staff'].includes(wantedRole))return res.status(400).json({error:'Noto‘g‘ri rol'})
  const hash=await bcrypt.hash(password,12)
  try{
    const r=await pool.query('INSERT INTO users(login,password_hash,full_name,role,school_id,phone,email) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id,login,full_name,role,status,phone,email',[login,hash,fullName,wantedRole,req.user.schoolId,phone||null,email||null])
    await audit(req,'create','users',r.rows[0].id,{role:wantedRole})
    res.status(201).json(r.rows[0])
  }catch{res.status(409).json({error:'Bu login band'})}
})

app.patch('/api/users/:id',auth,role('admin'),async(req,res)=>{
  const fields=[],values=[],map={status:'status',role:'role',fullName:'full_name',phone:'phone',email:'email'}
  for(const [key,column] of Object.entries(map))if(req.body[key]!==undefined){values.push(req.body[key]);fields.push(`${column}=$${values.length}`)}
  if(req.body.password){values.push(await bcrypt.hash(req.body.password,12));fields.push(`password_hash=$${values.length}`)}
  if(!fields.length)return res.status(400).json({error:'Yangilash uchun maydon yo‘q'})
  values.push(req.user.schoolId,req.params.id)
  const schoolParam=values.length-1
  const idParam=values.length
  const r=await pool.query(`UPDATE users SET ${fields.join(',')},updated_at=NOW() WHERE id=$${idParam} AND school_id=$${schoolParam} RETURNING id,login,full_name,role,status,phone,email`,values)
  if(!r.rows.length)return res.status(404).json({error:'Foydalanuvchi topilmadi'})
  await audit(req,'update','users',Number(req.params.id),req.body)
  res.json(r.rows[0])
})

app.get('/api/classes',auth,async(req,res)=>{const r=await pool.query(`SELECT c.*,u.full_name homeroom_teacher,(SELECT count(*) FROM students s WHERE s.class_id=c.id)::int student_count FROM classes c LEFT JOIN users u ON u.id=c.homeroom_teacher_id WHERE c.school_id=$1 ORDER BY c.grade,c.name`,[req.user.schoolId]);res.json(r.rows)})
app.post('/api/classes',auth,role('admin','staff'),async(req,res)=>{
  const b=req.body
  if(b.homeroomTeacherId&&!await ownedEntity('users',b.homeroomTeacherId,req.user.schoolId))return res.status(400).json({error:'O‘qituvchi bu maktabga tegishli emas'})
  const r=await pool.query('INSERT INTO classes(school_id,name,grade,academic_year,homeroom_teacher_id) VALUES($1,$2,$3,$4,$5) RETURNING *',[req.user.schoolId,b.name,b.grade||null,b.academicYear||null,b.homeroomTeacherId||null])
  await audit(req,'create','classes',r.rows[0].id)
  res.status(201).json(r.rows[0])
})

app.get('/api/subjects',auth,async(req,res)=>{const r=await pool.query('SELECT * FROM subjects WHERE school_id=$1 ORDER BY name',[req.user.schoolId]);res.json(r.rows)})
app.post('/api/subjects',auth,role('admin','staff'),async(req,res)=>{const r=await pool.query('INSERT INTO subjects(school_id,name,code) VALUES($1,$2,$3) RETURNING *',[req.user.schoolId,req.body.name,req.body.code||null]);await audit(req,'create','subjects',r.rows[0].id);res.status(201).json(r.rows[0])})

app.get('/api/students',auth,async(req,res)=>{const r=await pool.query(`SELECT s.*,u.full_name,u.login,u.status,c.name class_name FROM students s JOIN users u ON u.id=s.user_id LEFT JOIN classes c ON c.id=s.class_id WHERE s.school_id=$1 ORDER BY u.full_name`,[req.user.schoolId]);res.json(r.rows)})
app.post('/api/students',auth,role('admin','staff'),async(req,res)=>{
  const b=req.body
  if(!b.userId)return res.status(400).json({error:'Foydalanuvchi ID talab qilinadi'})
  if(!await ownedEntity('users',b.userId,req.user.schoolId))return res.status(400).json({error:'Foydalanuvchi bu maktabga tegishli emas'})
  if(b.classId&&!await ownedEntity('classes',b.classId,req.user.schoolId))return res.status(400).json({error:'Sinf bu maktabga tegishli emas'})
  const r=await pool.query('INSERT INTO students(user_id,school_id,class_id,student_code,date_of_birth,gender,address) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *',[b.userId,req.user.schoolId,b.classId||null,b.studentCode||null,b.dateOfBirth||null,b.gender||null,b.address||null])
  await audit(req,'create','students',r.rows[0].id)
  res.status(201).json(r.rows[0])
})

app.get('/api/timetable',auth,async(req,res)=>{const r=await pool.query(`SELECT t.*,c.name class_name,s.name subject_name,u.full_name teacher_name FROM timetable t JOIN classes c ON c.id=t.class_id JOIN subjects s ON s.id=t.subject_id LEFT JOIN users u ON u.id=t.teacher_id WHERE c.school_id=$1 ORDER BY t.day_of_week,t.lesson_number`,[req.user.schoolId]);res.json(r.rows)})
app.post('/api/timetable',auth,role('admin','staff','teacher'),async(req,res)=>{
  const b=req.body
  if(!await ownedEntity('classes',b.classId,req.user.schoolId)||!await ownedEntity('subjects',b.subjectId,req.user.schoolId))return res.status(400).json({error:'Sinf yoki fan bu maktabga tegishli emas'})
  if(b.teacherId&&!await ownedEntity('users',b.teacherId,req.user.schoolId))return res.status(400).json({error:'O‘qituvchi bu maktabga tegishli emas'})
  const r=await pool.query('INSERT INTO timetable(class_id,subject_id,teacher_id,day_of_week,lesson_number,starts_at,ends_at,room) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[b.classId,b.subjectId,b.teacherId||null,b.dayOfWeek,b.lessonNumber,b.startsAt||null,b.endsAt||null,b.room||null])
  await audit(req,'create','timetable',r.rows[0].id);res.status(201).json(r.rows[0])
})

app.get('/api/assignments',auth,async(req,res)=>{const r=await pool.query(`SELECT a.*,c.name class_name,s.name subject_name,u.full_name teacher_name,(SELECT count(*) FROM submissions q WHERE q.assignment_id=a.id)::int submission_count FROM assignments a LEFT JOIN classes c ON c.id=a.class_id LEFT JOIN subjects s ON s.id=a.subject_id LEFT JOIN users u ON u.id=a.teacher_id WHERE a.school_id=$1 ORDER BY a.created_at DESC`,[req.user.schoolId]);res.json(r.rows)})
app.post('/api/assignments',auth,role('admin','staff','teacher'),async(req,res)=>{
  const b=req.body
  if(!await ownedEntity('classes',b.classId,req.user.schoolId)||!await ownedEntity('subjects',b.subjectId,req.user.schoolId))return res.status(400).json({error:'Sinf yoki fan bu maktabga tegishli emas'})
  const teacherId=req.user.role==='teacher'?req.user.id:(b.teacherId||null)
  if(teacherId&&!await ownedEntity('users',teacherId,req.user.schoolId))return res.status(400).json({error:'O‘qituvchi bu maktabga tegishli emas'})
  const r=await pool.query('INSERT INTO assignments(school_id,class_id,subject_id,teacher_id,title,description,due_at,max_score,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',[req.user.schoolId,b.classId,b.subjectId,teacherId,b.title,b.description||null,b.dueAt||null,b.maxScore||100,b.status||'active'])
  await audit(req,'create','assignments',r.rows[0].id);res.status(201).json(r.rows[0])
})

app.get('/api/grades',auth,async(req,res)=>{const r=await pool.query(`SELECT g.*,u.full_name student_name,sub.name subject_name,c.name class_name FROM grades g JOIN students st ON st.id=g.student_id JOIN users u ON u.id=st.user_id LEFT JOIN subjects sub ON sub.id=g.subject_id LEFT JOIN classes c ON c.id=g.class_id WHERE g.school_id=$1 ORDER BY g.grade_date DESC,g.id DESC LIMIT 1000`,[req.user.schoolId]);res.json(r.rows)})
app.post('/api/grades',auth,role('admin','staff','teacher'),async(req,res)=>{
  const b=req.body
  if(!await ownedEntity('classes',b.classId,req.user.schoolId)||!await ownedEntity('subjects',b.subjectId,req.user.schoolId)||!await ownedEntity('students',b.studentId,req.user.schoolId))return res.status(400).json({error:'Sinf, fan yoki talaba bu maktabga tegishli emas'})
  const r=await pool.query('INSERT INTO grades(school_id,class_id,subject_id,teacher_id,student_id,grade_date,grade,comment,grading_type) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',[req.user.schoolId,b.classId,b.subjectId,req.user.id,b.studentId,b.gradeDate||null,b.grade,b.comment||null,b.gradingType||'lesson'])
  await audit(req,'create','grades',r.rows[0].id);res.status(201).json(r.rows[0])
})

app.get('/api/attendance',auth,async(req,res)=>{const r=await pool.query(`SELECT a.*,u.full_name student_name,c.name class_name FROM attendance a JOIN students st ON st.id=a.student_id JOIN users u ON u.id=st.user_id JOIN classes c ON c.id=a.class_id WHERE c.school_id=$1 ORDER BY a.attendance_date DESC LIMIT 1000`,[req.user.schoolId]);res.json(r.rows)})
app.post('/api/attendance',auth,role('admin','staff','teacher'),async(req,res)=>{
  const b=req.body
  if(!await ownedEntity('classes',b.classId,req.user.schoolId)||!await ownedEntity('students',b.studentId,req.user.schoolId))return res.status(400).json({error:'Sinf yoki talaba bu maktabga tegishli emas'})
  const r=await pool.query(`INSERT INTO attendance(class_id,subject_id,student_id,attendance_date,status,reason,marked_by) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(class_id,subject_id,student_id,attendance_date) DO UPDATE SET status=EXCLUDED.status,reason=EXCLUDED.reason,marked_by=EXCLUDED.marked_by RETURNING *`,[b.classId,b.subjectId||null,b.studentId,b.attendanceDate||new Date().toISOString().slice(0,10),b.status,b.reason||null,req.user.id])
  await audit(req,'mark','attendance',r.rows[0].id);res.status(201).json(r.rows[0])
})

app.get('/api/announcements',auth,async(req,res)=>{const r=await pool.query(`SELECT n.*,u.full_name author_name FROM announcements n LEFT JOIN users u ON u.id=n.author_id WHERE n.school_id=$1 ORDER BY n.published_at DESC LIMIT 100`,[req.user.schoolId]);res.json(r.rows)})
app.post('/api/announcements',auth,role('admin','staff','teacher'),async(req,res)=>{const b=req.body,r=await pool.query('INSERT INTO announcements(school_id,author_id,title,body,audience) VALUES($1,$2,$3,$4,$5) RETURNING *',[req.user.schoolId,req.user.id,b.title,b.body,b.audience||'all']);await audit(req,'create','announcements',r.rows[0].id);res.status(201).json(r.rows[0])})

app.get('/api/messages',auth,async(req,res)=>{const r=await pool.query(`SELECT m.*,u.full_name sender_name,v.full_name receiver_name FROM messages m LEFT JOIN users u ON u.id=m.sender_id LEFT JOIN users v ON v.id=m.receiver_id WHERE m.sender_id=$1 OR m.receiver_id=$1 ORDER BY m.created_at DESC LIMIT 500`,[req.user.id]);res.json(r.rows)})
app.post('/api/messages',auth,async(req,res)=>{const b=req.body,r=await pool.query('INSERT INTO messages(sender_id,receiver_id,subject,body) VALUES($1,$2,$3,$4) RETURNING *',[req.user.id,b.receiverId,b.subject||null,b.body]);await audit(req,'create','messages',r.rows[0].id);res.status(201).json(r.rows[0])})

app.get('/api/applications',auth,async(req,res)=>{
  if(req.user.role==='admin'||req.user.role==='staff'){
    const r=await pool.query(`SELECT a.*,u.full_name applicant_name FROM applications a LEFT JOIN users u ON u.id=a.applicant_id WHERE a.school_id=$1 ORDER BY a.created_at DESC`,[req.user.schoolId])
    return res.json(r.rows)
  }
  const r=await pool.query(`SELECT a.*,u.full_name applicant_name FROM applications a LEFT JOIN users u ON u.id=a.applicant_id WHERE a.applicant_id=$1 ORDER BY a.created_at DESC`,[req.user.id])
  res.json(r.rows)
})
app.post('/api/applications',auth,async(req,res)=>{const b=req.body,r=await pool.query('INSERT INTO applications(school_id,applicant_id,type,title,body) VALUES($1,$2,$3,$4,$5) RETURNING *',[req.user.schoolId,req.user.id,b.type||'other',b.title,b.body||null]);await audit(req,'create','applications',r.rows[0].id);res.status(201).json(r.rows[0])})
app.patch('/api/applications/:id',auth,role('admin','staff'),async(req,res)=>{const r=await pool.query('UPDATE applications SET status=$1,response=$2,updated_at=NOW() WHERE id=$3 AND school_id=$4 RETURNING *',[req.body.status||'reviewed',req.body.response||null,req.params.id,req.user.schoolId]);if(!r.rows.length)return res.status(404).json({error:'Ariza topilmadi'});await audit(req,'update','applications',Number(req.params.id),req.body);res.json(r.rows[0])})

app.get('/api/audit',auth,role('admin'),async(req,res)=>{const r=await pool.query(`SELECT l.*,u.full_name actor_name FROM audit_logs l LEFT JOIN users u ON u.id=l.actor_id WHERE u.school_id=$1 OR l.actor_id IS NULL ORDER BY l.created_at DESC LIMIT 500`,[req.user.schoolId]);res.json(r.rows)})
app.get('/api/school',auth,async(req,res)=>{const r=await pool.query('SELECT * FROM schools WHERE id=$1',[req.user.schoolId]);res.json(r.rows[0]||null)})
app.patch('/api/school',auth,role('admin'),async(req,res)=>{const r=await pool.query('UPDATE schools SET name=$1,address=$2,phone=$3 WHERE id=$4 RETURNING *',[req.body.name,req.body.address||null,req.body.phone||null,req.user.schoolId]);await audit(req,'update','schools',req.user.schoolId,req.body);res.json(r.rows[0])})

app.use('/api',(req,res)=>res.status(404).json({error:'API yo‘nalishi topilmadi'}))
app.listen(Number(process.env.PORT||3001),'0.0.0.0',async()=>{
  await initDatabase()
  console.log(`API listening on port ${process.env.PORT||3001}`)
})
