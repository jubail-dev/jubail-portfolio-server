import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { MongoClient, ObjectId } from "mongodb";
import { z } from "zod";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import nodemailer from "nodemailer";
import { v2 as cloudinary } from "cloudinary";
import multer from "multer";
import { fileTypeFromBuffer } from "file-type";

// Load environment variables
dotenv.config();

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
});

// Configure Multer memory storage and file validation
const upload = multer({
  storage: multer.memoryStorage(),

  limits: {
    fileSize: 10 * 1024 * 1024, // Maximum 10 MB
  },

  fileFilter: (req, file, callback) => {
    const allowedMimeTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf",
    ];

    if (!allowedMimeTypes.includes(file.mimetype)) {
      return callback(
        new Error("Only JPG, PNG, WEBP and PDF files are allowed."),
      );
    }

    callback(null, true);
  },
});

// Validate actual uploaded file content
const validateUploadedFile = async (req, res, next) => {
  try {
    if (!req.file) {
      return sendError(res, "Please select a file to upload.", 400);
    }

    const detectedType = await fileTypeFromBuffer(req.file.buffer);

    const allowedMimeTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf",
    ];

    if (!detectedType || !allowedMimeTypes.includes(detectedType.mime)) {
      return sendError(res, "Invalid file content.", 400);
    }

    if (detectedType.mime !== req.file.mimetype) {
      return sendError(res, "File content does not match its MIME type.", 400);
    }

    req.file.detectedMimeType = detectedType.mime;

    next();
  } catch (error) {
    next(error);
  }
};

// Validate multiple uploaded image files
const validateUploadedFiles = async (req, res, next) => {
  try {
    if (!req.files || req.files.length === 0) {
      return sendError(res, "Please select at least one image.", 400);
    }

    for (const file of req.files) {
      const detectedType = await fileTypeFromBuffer(file.buffer);

      const allowedMimeTypes = ["image/jpeg", "image/png", "image/webp"];

      if (!detectedType || !allowedMimeTypes.includes(detectedType.mime)) {
        return sendError(
          res,
          "Only valid JPG, PNG and WEBP images are allowed.",
          400,
        );
      }

      if (detectedType.mime !== file.mimetype) {
        return sendError(
          res,
          "File content does not match its MIME type.",
          400,
        );
      }

      file.detectedMimeType = detectedType.mime;
    }

    next();
  } catch (error) {
    next(error);
  }
};

// Reusable Cloudinary upload helper
const uploadToCloudinary = (fileBuffer, options = {}) => {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      options,
      (error, result) => {
        if (error) {
          return reject(error);
        }

        resolve(result);
      },
    );

    uploadStream.end(fileBuffer);
  });
};

const deleteFromCloudinary = (publicId, resourceType = "image") => {
  return cloudinary.uploader.destroy(publicId, {
    resource_type: resourceType,
    invalidate: true,
  });
};

const transporter = nodemailer.createTransport({
  host: "smtp.gmail.com",
  port: 465,
  secure: true,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_APP_PASSWORD,
  },
});

// Initialize MongoDB client
const client = new MongoClient(process.env.MONGODB_URI);

let db;

// Connect to MongoDB

const connectDB = async () => {
  try {
    await client.connect();

    db = client.db("jubail-portfolio");

    // Initialize projects collection
    await db.createCollection("projects").catch((error) => {
      if (error.codeName !== "NamespaceExists") {
        throw error;
      }
    });

    // Create project indexes
    await db.collection("projects").createIndex({ slug: 1 }, { unique: true });

    await db.collection("projects").createIndex({ status: 1 });

    await db.collection("projects").createIndex({
      isFeatured: 1,
      featuredOrder: 1,
    });

    await db.collection("projects").createIndex(
      { featuredOrder: 1 },
      {
        unique: true,
        partialFilterExpression: {
          isFeatured: true,
          status: "published",
        },
        name: "unique_featured_project_order",
      },
    );

    // Initialize contact messages collection
    await db.createCollection("contact-messages").catch((error) => {
      if (error.codeName !== "NamespaceExists") {
        throw error;
      }
    });

    // Initialize portfolio profiles collection
    await db.createCollection("profiles").catch((error) => {
      if (error.codeName !== "NamespaceExists") {
        throw error;
      }
    });

    // Initialize skills collection
    await db.createCollection("skills").catch((error) => {
      if (error.codeName !== "NamespaceExists") {
        throw error;
      }
    });

    // Initialize educations collection
    await db.createCollection("educations").catch((error) => {
      if (error.codeName !== "NamespaceExists") {
        throw error;
      }
    });

    // Initialize experiences collection
    await db.createCollection("experiences").catch((error) => {
      if (error.codeName !== "NamespaceExists") {
        throw error;
      }
    });

    // Create experience index
    await db.collection("experiences").createIndex({
      displayOrder: 1,
    });

    // Initialize achievements collection
    await db.createCollection("achievements").catch((error) => {
      if (error.codeName !== "NamespaceExists") {
        throw error;
      }
    });

    // Create achievements index
    await db.collection("achievements").createIndex({
      displayOrder: 1,
    });

    // Initialize site settings collection
    await db.createCollection("site-settings").catch((error) => {
      if (error.codeName !== "NamespaceExists") {
        throw error;
      }
    });

    // Create unique site settings index
    await db
      .collection("site-settings")
      .createIndex({ settingsKey: 1 }, { unique: true });

    // Create skills indexes
    await db.collection("skills").createIndex({ name: 1 }, { unique: true });

    await db.collection("skills").createIndex({
      category: 1,
      displayOrder: 1,
    });

    // Create education index
    await db.collection("educations").createIndex({
      displayOrder: 1,
    });

    // Create portfolio profile index
    await db
      .collection("profiles")
      .createIndex({ profileKey: 1 }, { unique: true });

    // Create contact message indexes
    await db.collection("contact-messages").createIndex({
      createdAt: -1,
    });

    await db.collection("contact-messages").createIndex({
      isRead: 1,
      createdAt: -1,
    });

    // Initialize analytics events collection
    await db.createCollection("analytics-events").catch((error) => {
      if (error.codeName !== "NamespaceExists") {
        throw error;
      }
    });

    // Create analytics indexes
    await db.collection("analytics-events").createIndex({
      eventType: 1,
      createdAt: -1,
    });

    await db.collection("analytics-events").createIndex({
      projectId: 1,
      createdAt: -1,
    });

    console.log("MongoDB connected successfully!");
  } catch (error) {
    console.error("MongoDB connection failed:", error.message);
    process.exit(1);
  }
};

// Send standardized success response
const sendSuccess = (res, message, data = null, statusCode = 200) => {
  return res.status(statusCode).json({
    success: true,
    message,
    data,
  });
};

// Send standardized error response
const sendError = (res, message, statusCode = 500) => {
  return res.status(statusCode).json({
    success: false,
    message,
  });
};

// Escape HTML characters for safe email rendering
const escapeHTML = (value) => {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
};

// Verify admin authentication
const verifyAdmin = (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    return sendError(res, "Authentication required.", 401);
  }

  const token = authHeader.split(" ")[1];

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    if (
      typeof decoded !== "object" ||
      decoded.role !== "admin" ||
      decoded.email?.toLowerCase() !== process.env.ADMIN_EMAIL?.toLowerCase()
    ) {
      return sendError(res, "Access denied.", 403);
    }

    req.admin = decoded;

    next();
  } catch (error) {
    return sendError(res, "Invalid or expired token.", 401);
  }
};

// Validate project data
const projectSchema = z
  .object({
    title: z.string().trim().min(2).max(100),
    slug: z.string().trim().min(2).max(120),
    shortDescription: z.string().trim().min(10).max(250),
    description: z.string().trim().min(20).max(10000),
    coverImage: z.string().url(),
    screenshots: z.array(z.string().url()).default([]),
    coverImagePublicId: z.string().optional().default(""),
    screenshotsPublicIds: z.array(z.string()).default([]),
    technologies: z.array(z.string().trim().min(1)).min(1),
    category: z.string().trim().min(2).max(50),
    features: z.array(z.string().trim().min(1)).default([]),
    challenges: z.string().trim().max(3000).default(""),
    solutions: z.string().trim().max(3000).default(""),
    futureImprovements: z.string().trim().max(3000).default(""),
    liveUrl: z.string().url().or(z.literal("")).default(""),
    clientGithubUrl: z.string().url().or(z.literal("")).default(""),
    serverGithubUrl: z.string().url().or(z.literal("")).default(""),
    status: z.enum(["draft", "published"]).default("draft"),

    isFeatured: z.boolean().default(false),
    featuredOrder: z.number().int().min(1).max(3).nullable().default(null),
  })
  .superRefine((data, ctx) => {
    if (data.isFeatured && data.status !== "published") {
      ctx.addIssue({
        code: "custom",
        path: ["status"],
        message: "Only published projects can be featured.",
      });
    }

    if (data.isFeatured && data.featuredOrder === null) {
      ctx.addIssue({
        code: "custom",
        path: ["featuredOrder"],
        message: "Featured projects must have an order.",
      });
    }

    if (!data.isFeatured && data.featuredOrder !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["featuredOrder"],
        message: "Non-featured projects cannot have a featured order.",
      });
    }

    // Validate project cover image public ID
    if (
      data.coverImagePublicId &&
      !data.coverImagePublicId.startsWith("jubail-portfolio/projects/covers/")
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["coverImagePublicId"],
        message: "Invalid project cover image reference.",
      });
    }

    // Validate project screenshot public IDs
    if (
      data.screenshotsPublicIds.some(
        (publicId) =>
          !publicId.startsWith("jubail-portfolio/projects/screenshots/"),
      )
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["screenshotsPublicIds"],
        message: "Invalid project screenshot reference.",
      });
    }

    // Ensure screenshot URLs and public IDs match
    if (
      data.screenshotsPublicIds.length > 0 &&
      data.screenshotsPublicIds.length !== data.screenshots.length
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["screenshotsPublicIds"],
        message: "Screenshot URLs and public IDs must match.",
      });
    }
  });

// Validate admin login data
const adminLoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

// Validate featured project data
const featuredProjectSchema = z
  .object({
    isFeatured: z.boolean(),
    featuredOrder: z.number().int().min(1).max(3).nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.isFeatured && data.featuredOrder === null) {
      ctx.addIssue({
        code: "custom",
        path: ["featuredOrder"],
        message: "Featured projects must have an order.",
      });
    }

    if (!data.isFeatured && data.featuredOrder !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["featuredOrder"],
        message: "Non-featured projects cannot have an order.",
      });
    }
  });

// Contact message validation schema
const contactMessageSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters.")
    .max(80, "Name cannot exceed 80 characters."),

  email: z
    .string()
    .trim()
    .email("Please provide a valid email address.")
    .max(254, "Email is too long.")
    .transform((value) => value.toLowerCase()),

  subject: z
    .string()
    .trim()
    .min(3, "Subject must be at least 3 characters.")
    .max(120, "Subject cannot exceed 120 characters."),

  message: z
    .string()
    .trim()
    .min(10, "Message must be at least 10 characters.")
    .max(3000, "Message cannot exceed 3000 characters."),

  website: z.string().optional(),
});

// Portfolio profile validation schema
const profileSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters.")
    .max(80, "Name cannot exceed 80 characters."),

  professionalDesignation: z
    .string()
    .trim()
    .min(2, "Designation is required.")
    .max(100, "Designation cannot exceed 100 characters."),

  profilePhoto: z.union([z.string().url(), z.literal("")]),
  profilePhotoPublicId: z.string().trim().optional(),
  heroIntroduction: z
    .string()
    .trim()
    .max(300, "Hero introduction cannot exceed 300 characters."),

  aboutMeDescription: z
    .string()
    .trim()
    .max(3000, "About description cannot exceed 3000 characters."),

  professionalAvailability: z
    .string()
    .trim()
    .max(100, "Availability cannot exceed 100 characters."),

  email: z.union([z.string().email(), z.literal("")]),

  phoneNumber: z.string().trim().max(30),

  whatsappNumber: z.string().trim().max(30),

  socialLinks: z.object({
    github: z.union([z.string().url(), z.literal("")]),
    linkedin: z.union([z.string().url(), z.literal("")]),
    facebook: z.union([z.string().url(), z.literal("")]),
    twitter: z.union([z.string().url(), z.literal("")]),
  }),

  resumePDF: z.union([z.string().url(), z.literal("")]),
  resumePDFPublicId: z.string().trim().optional().default(""),
  resumePDFResourceType: z.literal("raw").optional().default("raw"),
});

const skillSchema = z.object({
  name: z.string().trim().min(1).max(60),

  category: z.enum([
    "Frontend Development",
    "Backend Development",
    "UI/UX and Design",
    "Tools and Platforms",
  ]),

  icon: z.string().trim().max(80).default(""),

  isActive: z.boolean().default(true),

  displayOrder: z.number().int().min(0).max(1000).default(0),
});

const educationSchema = z.object({
  institutionName: z.string().trim().min(2).max(150),

  degreeProgram: z.string().trim().min(2).max(150),

  departmentSubject: z.string().trim().min(2).max(150),

  studyDuration: z.string().trim().min(2).max(60),

  currentStatus: z.string().trim().min(2).max(50),

  academicAchievements: z.array(z.string().trim().min(1).max(200)).default([]),

  displayOrder: z.number().int().min(0).max(1000).default(0),

  isActive: z.boolean().default(true),
});

const experienceSchema = z.object({
  companyName: z.string().trim().min(2).max(150),
  jobTitle: z.string().trim().min(2).max(150),
  employmentType: z.enum([
    "Full-time",
    "Part-time",
    "Internship",
    "Freelance",
    "Contract",
    "Self-employed",
    "Development Experience",
  ]),
  duration: z.string().trim().min(2).max(100),
  responsibilities: z.array(z.string().trim().min(1).max(500)).min(1),
  achievements: z.array(z.string().trim().min(1).max(500)).default([]),
  technologies: z.array(z.string().trim().min(1).max(60)).default([]),
  displayOrder: z.number().int().min(0).max(1000).default(0),
  isActive: z.boolean().default(true),
});

const achievementSchema = z
  .object({
    title: z.string().trim().min(2).max(150),

    issuingOrganization: z.string().trim().min(2).max(150),

    date: z.string().trim().min(2).max(50),

    description: z.string().trim().max(1000).default(""),

    certificateImage: z.string().trim().url().or(z.literal("")).default(""),

    certificatePublicId: z.string().trim().optional().default(""),
    certificateResourceType: z
      .enum(["image", "raw"])
      .optional()
      .default("image"),

    certificateLink: z.string().trim().url().or(z.literal("")).default(""),

    displayOrder: z.number().int().min(0).max(1000).default(0),

    isActive: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (
      data.certificatePublicId &&
      !data.certificatePublicId.startsWith(
        "jubail-portfolio/achievements/certificates/",
      )
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["certificatePublicId"],
        message: "Invalid certificate reference.",
      });
    }
  });

const siteSettingsSchema = z.object({
  websiteTitle: z.string().trim().min(2).max(100),
  websiteDescription: z.string().trim().min(10).max(300),
  logo: z.string().trim().url().or(z.literal("")).default(""),
  favicon: z.string().trim().url().or(z.literal("")).default(""),

  themePreferences: z.object({
    primaryColor: z.string().trim().default(""),
    accentColor: z.string().trim().default(""),
  }),

  socialLinks: z.object({
    github: z.string().trim().url().or(z.literal("")).default(""),
    linkedin: z.string().trim().url().or(z.literal("")).default(""),
    facebook: z.string().trim().url().or(z.literal("")).default(""),
    twitter: z.string().trim().url().or(z.literal("")).default(""),
  }),

  seoDefaults: z.object({
    metaTitle: z.string().trim().max(100).default(""),
    metaDescription: z.string().trim().max(300).default(""),
    ogImage: z.string().trim().url().or(z.literal("")).default(""),
    canonicalUrl: z.string().trim().url().or(z.literal("")).default(""),
  }),
});

// Initialize Express application
const app = express();

const PORT = process.env.PORT || 5000;

// Apply security headers
app.use(helmet());

// Configure API rate limiting
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many requests. Please try again later.",
  },
});

// Contact form rate limiter
const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many messages. Please try again later.",
  },
});

// Apply rate limiting to API routes
app.use("/api", apiLimiter);

// Configure CORS
app.use(
  cors({
    origin: process.env.CLIENT_URL,
    credentials: true,
  }),
);

// Parse incoming request bodies
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Check database connection
app.get("/api/health", async (req, res) => {
  try {
    await db.command({ ping: 1 });

    res.status(200).json({
      success: true,
      message: "Database connection is healthy!",
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: "Database connection failed.",
    });
  }
});

// Admin login
app.post("/api/auth/login", async (req, res, next) => {
  try {
    const validation = adminLoginSchema.safeParse(req.body);

    if (!validation.success) {
      return sendError(res, "Invalid email or password.", 400);
    }

    const { email, password } = validation.data;

    if (
      !process.env.ADMIN_EMAIL ||
      !process.env.ADMIN_PASSWORD_HASH ||
      !process.env.JWT_SECRET
    ) {
      return sendError(res, "Admin authentication is not configured.", 500);
    }

    const isEmailValid =
      email.toLowerCase() === process.env.ADMIN_EMAIL.toLowerCase();

    const isPasswordValid = await bcrypt.compare(
      password,
      process.env.ADMIN_PASSWORD_HASH,
    );

    if (!isEmailValid || !isPasswordValid) {
      return sendError(res, "Invalid email or password.", 401);
    }

    const token = jwt.sign(
      {
        email: process.env.ADMIN_EMAIL,
        role: "admin",
      },
      process.env.JWT_SECRET,
      { expiresIn: "1d" },
    );

    return sendSuccess(res, "Admin login successful!", { token });
  } catch (error) {
    next(error);
  }
});

// Public: Track website visits
app.post("/api/analytics/visit", async (req, res) => {
  try {
    await db.collection("analytics-events").insertOne({
      eventType: "visit",
      createdAt: new Date(),
    });

    return sendSuccess(res, "Website visit tracked successfully.");
  } catch (error) {
    console.error("Website visit tracking error:", error);

    return sendError(res, "Failed to track website visit.");
  }
});

// Public: Track project views
app.post("/api/analytics/project-view", async (req, res) => {
  try {
    const { projectId } = req.body;

    if (typeof projectId !== "string" || !ObjectId.isValid(projectId)) {
      return sendError(res, "Invalid project ID.", 400);
    }

    const project = await db.collection("projects").findOne({
      _id: new ObjectId(projectId),
      status: "published",
    });

    if (!project) {
      return sendError(res, "Published project not found.", 404);
    }

    await db.collection("analytics-events").insertOne({
      eventType: "project_view",
      projectId: project._id,
      createdAt: new Date(),
    });

    return sendSuccess(res, "Project view tracked successfully.");
  } catch (error) {
    console.error("Project view tracking error:", error);

    return sendError(res, "Failed to track project view.");
  }
});

// Public: Track resume downloads
app.post("/api/analytics/resume-download", async (req, res) => {
  try {
    await db.collection("analytics-events").insertOne({
      eventType: "resume_download",
      createdAt: new Date(),
    });

    return sendSuccess(res, "Resume download tracked successfully.");
  } catch (error) {
    console.error("Resume download tracking error:", error);

    return sendError(res, "Failed to track resume download.");
  }
});

// Public: Submit contact message

app.post("/api/contact", contactLimiter, async (req, res) => {
  try {
    // Validate contact message
    const validation = contactMessageSchema.safeParse(req.body);

    if (!validation.success) {
      return sendError(res, "Invalid contact message.", 400);
    }

    const { fullName, email, subject, message, website } = validation.data;

    // Honeypot spam protection
    if (website && website.trim() !== "") {
      return sendSuccess(res, "Message received successfully.", null, 201);
    }

    // Save message to MongoDB
    const newMessage = {
      fullName,
      email,
      subject,
      message,
      isRead: false,
      createdAt: new Date(),
    };

    const result = await db
      .collection("contact-messages")
      .insertOne(newMessage);

    // Track contact form submission
    try {
      await db.collection("analytics-events").insertOne({
        eventType: "contact_submission",
        createdAt: new Date(),
      });
    } catch (analyticsError) {
      console.error("Contact analytics tracking error:", analyticsError);
    }

    // Send email notification after saving the message
    if (process.env.EMAIL_USER && process.env.EMAIL_APP_PASSWORD) {
      try {
        // Escape visitor input before inserting into HTML
        const safeName = escapeHTML(fullName);
        const safeEmail = escapeHTML(email);
        const safeSubject = escapeHTML(subject);
        const safeMessage = escapeHTML(message);

        await transporter.sendMail({
          from: `"Jubail Portfolio" <${process.env.EMAIL_USER}>`,
          to: process.env.EMAIL_USER,
          replyTo: email,
          subject: `New Portfolio Message: ${subject}`,

          // Plain text fallback
          text: `
You have received a new message from your portfolio.

Name: ${fullName}
Email: ${email}
Subject: ${subject}

Message:
${message}
          `,

          // HTML email template
          html: `
            <!DOCTYPE html>
            <html lang="en">
              <head>
                <meta charset="UTF-8" />
                <meta name="viewport" content="width=device-width, initial-scale=1.0" />
              </head>

              <body style="margin:0;padding:24px;background:#f4f6f8;font-family:Arial,sans-serif;color:#17202a;">
                <div style="max-width:620px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden;">

                  <!-- Header -->
                  <div style="padding:26px 30px;background:#111827;color:#ffffff;">
                    <p style="margin:0 0 8px;color:#f5b813;font-size:12px;font-weight:700;letter-spacing:1.5px;">
                      NEW PORTFOLIO MESSAGE
                    </p>

                    <h1 style="margin:0;font-size:22px;line-height:1.3;">
                      You have a new message
                    </h1>

                    <p style="margin:10px 0 0;color:#d1d5db;font-size:14px;">
                      Someone contacted you through your portfolio website.
                    </p>
                  </div>

                  <!-- Message Details -->
                  <div style="padding:28px 30px;">

                    <!-- Sender -->
                    <div style="margin-bottom:20px;">
                      <p style="margin:0 0 6px;color:#6b7280;font-size:12px;font-weight:700;text-transform:uppercase;">
                        Sender
                      </p>

                      <p style="margin:0;font-size:16px;font-weight:700;">
                        ${safeName}
                      </p>

                      <p style="margin:6px 0 0;font-size:14px;">
                        <a
                          href="mailto:${safeEmail}"
                          style="color:#2563eb;text-decoration:none;"
                        >
                          ${safeEmail}
                        </a>
                      </p>
                    </div>

                    <!-- Subject -->
                    <div style="margin-bottom:20px;">
                      <p style="margin:0 0 6px;color:#6b7280;font-size:12px;font-weight:700;text-transform:uppercase;">
                        Subject
                      </p>

                      <p style="margin:0;font-size:15px;">
                        ${safeSubject}
                      </p>
                    </div>

                    <!-- Message -->
                    <div style="padding:18px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;">
                      <p style="margin:0 0 10px;color:#6b7280;font-size:12px;font-weight:700;text-transform:uppercase;">
                        Message
                      </p>

                      <div style="font-size:14px;line-height:1.7;white-space:pre-wrap;overflow-wrap:anywhere;">
                        ${safeMessage}
                      </div>
                    </div>

                    <p style="margin:22px 0 0;font-size:13px;color:#6b7280;">
                      You can reply directly to this email to contact ${safeName}.
                    </p>

                  </div>

                  <!-- Footer -->
                  <div style="padding:18px 30px;background:#f9fafb;border-top:1px solid #e5e7eb;color:#9ca3af;font-size:12px;">
                    Jubail Portfolio · Contact Notification
                  </div>

                </div>
              </body>
            </html>
          `,
        });

        console.log("Contact notification email sent successfully.");
      } catch (emailError) {
        console.error("Contact notification email failed:", emailError);
      }
    }

    // Return success response
    return sendSuccess(
      res,
      "Message received successfully.",
      {
        messageId: result.insertedId,
      },
      201,
    );
  } catch (error) {
    console.error("Contact message submission error:", error);

    return sendError(res, "Failed to submit your message.", 500);
  }
});

// Get public portfolio profile
app.get("/api/profile", async (req, res) => {
  try {
    const profile = await db.collection("profiles").findOne(
      { profileKey: "main" },
      {
        projection: {
          _id: 0,
          profileKey: 0,
          createdAt: 0,
          updatedAt: 0,
        },
      },
    );

    return sendSuccess(res, "Profile retrieved successfully.", profile);
  } catch (error) {
    console.error("Get profile error:", error);
    return sendError(res, "Failed to retrieve profile.");
  }
});

// Get active skills for public portfolio
app.get("/api/skills", async (req, res, next) => {
  try {
    const skills = await db
      .collection("skills")
      .find({ isActive: true })
      .sort({ category: 1, displayOrder: 1 })
      .toArray();

    return sendSuccess(res, "Skills retrieved successfully!", skills);
  } catch (error) {
    next(error);
  }
});

// Get active education entries for public portfolio
app.get("/api/education", async (req, res, next) => {
  try {
    const educations = await db
      .collection("educations")
      .find({ isActive: true })
      .sort({ displayOrder: 1 })
      .toArray();

    return sendSuccess(
      res,
      "Education entries retrieved successfully!",
      educations,
    );
  } catch (error) {
    next(error);
  }
});

// Get all education entries for admin dashboard
app.get("/api/admin/education", verifyAdmin, async (req, res, next) => {
  try {
    const educations = await db
      .collection("educations")
      .find({})
      .sort({ displayOrder: 1 })
      .toArray();

    return sendSuccess(
      res,
      "Education entries retrieved successfully!",
      educations,
    );
  } catch (error) {
    next(error);
  }
});

// Create a new education entry
app.post("/api/admin/education", verifyAdmin, async (req, res, next) => {
  try {
    const validation = educationSchema.safeParse(req.body);

    if (!validation.success) {
      return sendError(res, validation.error.issues[0].message, 400);
    }

    const educationData = {
      ...validation.data,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await db.collection("educations").insertOne(educationData);

    return sendSuccess(
      res,
      "Education entry created successfully!",
      {
        _id: result.insertedId,
        ...educationData,
      },
      201,
    );
  } catch (error) {
    next(error);
  }
});

// Update an education entry
app.put("/api/admin/education/:id", verifyAdmin, async (req, res, next) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      return sendError(res, "Invalid education ID!", 400);
    }

    const validation = educationSchema.safeParse(req.body);

    if (!validation.success) {
      return sendError(res, validation.error.issues[0].message, 400);
    }

    const result = await db.collection("educations").findOneAndUpdate(
      { _id: new ObjectId(req.params.id) },
      {
        $set: {
          ...validation.data,
          updatedAt: new Date(),
        },
      },
      { returnDocument: "after" },
    );

    if (!result) {
      return sendError(res, "Education entry not found!", 404);
    }

    return sendSuccess(res, "Education entry updated successfully!", result);
  } catch (error) {
    next(error);
  }
});

// Delete an education entry
app.delete("/api/admin/education/:id", verifyAdmin, async (req, res, next) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      return sendError(res, "Invalid education ID!", 400);
    }

    const result = await db.collection("educations").deleteOne({
      _id: new ObjectId(req.params.id),
    });

    if (result.deletedCount === 0) {
      return sendError(res, "Education entry not found!", 404);
    }

    return sendSuccess(res, "Education entry deleted successfully!");
  } catch (error) {
    next(error);
  }
});

// Get active experience entries for public portfolio
app.get("/api/experience", async (req, res, next) => {
  try {
    const experiences = await db
      .collection("experiences")
      .find({ isActive: true })
      .sort({ displayOrder: 1 })
      .toArray();

    return sendSuccess(
      res,
      "Experience entries retrieved successfully!",
      experiences,
    );
  } catch (error) {
    next(error);
  }
});

// Get all experience entries for admin dashboard
app.get("/api/admin/experience", verifyAdmin, async (req, res, next) => {
  try {
    const experiences = await db
      .collection("experiences")
      .find({})
      .sort({ displayOrder: 1 })
      .toArray();

    return sendSuccess(
      res,
      "Experience entries retrieved successfully!",
      experiences,
    );
  } catch (error) {
    next(error);
  }
});

// Create a new experience entry
app.post("/api/admin/experience", verifyAdmin, async (req, res, next) => {
  try {
    const validation = experienceSchema.safeParse(req.body);

    if (!validation.success) {
      return sendError(res, validation.error.issues[0].message, 400);
    }

    const experienceData = {
      ...validation.data,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await db.collection("experiences").insertOne(experienceData);

    return sendSuccess(
      res,
      "Experience entry created successfully!",
      { _id: result.insertedId, ...experienceData },
      201,
    );
  } catch (error) {
    next(error);
  }
});

// Update an existing experience entry
app.put("/api/admin/experience/:id", verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return sendError(res, "Invalid experience ID!", 400);
    }

    const validation = experienceSchema.safeParse(req.body);

    if (!validation.success) {
      return sendError(res, validation.error.issues[0].message, 400);
    }

    const experienceData = {
      ...validation.data,
      updatedAt: new Date(),
    };

    const result = await db
      .collection("experiences")
      .findOneAndUpdate(
        { _id: new ObjectId(id) },
        { $set: experienceData },
        { returnDocument: "after" },
      );

    if (!result) {
      return sendError(res, "Experience entry not found!", 404);
    }

    return sendSuccess(res, "Experience entry updated successfully!", result);
  } catch (error) {
    next(error);
  }
});

// Delete an experience entry
app.delete("/api/admin/experience/:id", verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return sendError(res, "Invalid experience ID!", 400);
    }

    const result = await db
      .collection("experiences")
      .deleteOne({ _id: new ObjectId(id) });

    if (result.deletedCount === 0) {
      return sendError(res, "Experience entry not found!", 404);
    }

    return sendSuccess(res, "Experience entry deleted successfully!");
  } catch (error) {
    next(error);
  }
});

// Get all skills for admin dashboard
app.get("/api/admin/skills", verifyAdmin, async (req, res, next) => {
  try {
    const skills = await db
      .collection("skills")
      .find({})
      .sort({ category: 1, displayOrder: 1 })
      .toArray();

    return sendSuccess(res, "Skills retrieved successfully!", skills);
  } catch (error) {
    next(error);
  }
});

// Create a new skill
app.post("/api/admin/skills", verifyAdmin, async (req, res, next) => {
  try {
    const validation = skillSchema.safeParse(req.body);

    if (!validation.success) {
      return sendError(res, "Invalid skill data!", 400);
    }

    const skill = {
      ...validation.data,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await db.collection("skills").insertOne(skill);

    return sendSuccess(
      res,
      "Skill created successfully!",
      { ...skill, _id: result.insertedId },
      201,
    );
  } catch (error) {
    if (error.code === 11000) {
      return sendError(res, "This skill already exists!", 409);
    }

    next(error);
  }
});

// Update an existing skill
app.put("/api/admin/skills/:id", verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return sendError(res, "Invalid skill ID!", 400);
    }

    const validation = skillSchema.safeParse(req.body);

    if (!validation.success) {
      return sendError(res, "Invalid skill data!", 400);
    }

    const result = await db.collection("skills").findOneAndUpdate(
      { _id: new ObjectId(id) },
      {
        $set: {
          ...validation.data,
          updatedAt: new Date(),
        },
      },
      { returnDocument: "after" },
    );

    if (!result) {
      return sendError(res, "Skill not found!", 404);
    }

    return sendSuccess(res, "Skill updated successfully!", result);
  } catch (error) {
    if (error.code === 11000) {
      return sendError(res, "This skill already exists!", 409);
    }

    next(error);
  }
});

// Delete an existing skill
app.delete("/api/admin/skills/:id", verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return sendError(res, "Invalid skill ID!", 400);
    }

    const result = await db.collection("skills").deleteOne({
      _id: new ObjectId(id),
    });

    if (result.deletedCount === 0) {
      return sendError(res, "Skill not found!", 404);
    }

    return sendSuccess(res, "Skill deleted successfully!");
  } catch (error) {
    next(error);
  }
});

// Get public achievements
app.get("/api/achievements", async (req, res) => {
  try {
    const achievements = await db
      .collection("achievements")
      .find({ isActive: true })
      .sort({ displayOrder: 1 })
      .toArray();

    return sendSuccess(res, "Achievements fetched successfully", achievements);
  } catch (error) {
    console.error("Get achievements error:", error);
    return sendError(res, "Failed to fetch achievements");
  }
});

// Get all achievements (Admin)
app.get("/api/admin/achievements", verifyAdmin, async (req, res) => {
  try {
    const achievements = await db
      .collection("achievements")
      .find({})
      .sort({ displayOrder: 1 })
      .toArray();

    return sendSuccess(res, "Achievements fetched successfully", achievements);
  } catch (error) {
    console.error("Admin get achievements error:", error);
    return sendError(res, "Failed to fetch achievements");
  }
});

// Create new achievement (Admin)
app.post("/api/admin/achievements", verifyAdmin, async (req, res) => {
  try {
    const validation = achievementSchema.safeParse(req.body);

    if (!validation.success) {
      return sendError(res, validation.error.issues[0].message, 400);
    }

    const achievementData = {
      ...validation.data,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await db
      .collection("achievements")
      .insertOne(achievementData);

    return sendSuccess(
      res,
      "Achievement created successfully",
      {
        _id: result.insertedId,
        ...achievementData,
      },
      201,
    );
  } catch (error) {
    console.error("Create achievement error:", error);
    return sendError(res, "Failed to create achievement");
  }
});

// Update achievement (Admin)

app.put("/api/admin/achievements/:id", verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return sendError(res, "Invalid achievement ID", 400);
    }

    const validation = achievementSchema.safeParse(req.body);

    if (!validation.success) {
      return sendError(res, validation.error.issues[0].message, 400);
    }

    // Get the existing achievement
    const existingAchievement = await db
      .collection("achievements")
      .findOne({ _id: new ObjectId(id) });

    if (!existingAchievement) {
      return sendError(res, "Achievement not found", 404);
    }

    // Preserve the previous certificate public ID if not provided
    const newCertificatePublicId =
      req.body.certificatePublicId ??
      existingAchievement.certificatePublicId ??
      "";

    // Preserve the previous certificate resource type if not provided
    const newCertificateResourceType =
      req.body.certificateResourceType ??
      existingAchievement.certificateResourceType ??
      "image";

    // Validate certificate public ID
    if (
      newCertificatePublicId &&
      !newCertificatePublicId.startsWith(
        "jubail-portfolio/achievements/certificates/",
      )
    ) {
      return sendError(res, "Invalid certificate reference.", 400);
    }

    // Validate certificate resource type
    if (!["image", "raw"].includes(newCertificateResourceType)) {
      return sendError(res, "Invalid certificate resource type.", 400);
    }

    // Update achievement in MongoDB
    const updatedAchievement = await db
      .collection("achievements")
      .findOneAndUpdate(
        { _id: new ObjectId(id) },
        {
          $set: {
            ...validation.data,
            certificatePublicId: newCertificatePublicId,
            certificateResourceType: newCertificateResourceType,
            updatedAt: new Date(),
          },
        },
        { returnDocument: "after" },
      );

    if (!updatedAchievement) {
      return sendError(res, "Achievement not found", 404);
    }

    // Delete the previous certificate after successful update
    if (
      existingAchievement.certificatePublicId &&
      existingAchievement.certificatePublicId !== newCertificatePublicId &&
      existingAchievement.certificatePublicId.startsWith(
        "jubail-portfolio/achievements/certificates/",
      )
    ) {
      try {
        const oldResourceType =
          existingAchievement.certificateResourceType === "raw"
            ? "raw"
            : "image";

        const deleteResult = await deleteFromCloudinary(
          existingAchievement.certificatePublicId,
          oldResourceType,
        );

        console.log("Cloudinary certificate deletion:", deleteResult);

        if (deleteResult.result !== "ok") {
          console.error("Old certificate cleanup:", deleteResult);
        }
      } catch (error) {
        console.error("Failed to delete old certificate:", error);
      }
    }

    return sendSuccess(
      res,
      "Achievement updated successfully",
      updatedAchievement,
    );
  } catch (error) {
    console.error("Update achievement error:", error);
    return sendError(res, "Failed to update achievement");
  }
});

// Delete achievement (Admin)

app.delete("/api/admin/achievements/:id", verifyAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return sendError(res, "Invalid achievement ID", 400);
    }

    // Get the existing achievement before deletion
    const existingAchievement = await db
      .collection("achievements")
      .findOne({ _id: new ObjectId(id) });

    if (!existingAchievement) {
      return sendError(res, "Achievement not found", 404);
    }

    // Delete achievement from MongoDB
    const result = await db
      .collection("achievements")
      .deleteOne({ _id: new ObjectId(id) });

    if (result.deletedCount === 0) {
      return sendError(res, "Achievement not found", 404);
    }

    // Delete associated certificate from Cloudinary
    if (
      existingAchievement.certificatePublicId &&
      existingAchievement.certificatePublicId.startsWith(
        "jubail-portfolio/achievements/certificates/",
      )
    ) {
      try {
        const resourceType =
          existingAchievement.certificateResourceType === "raw"
            ? "raw"
            : "image";

        const deleteResult = await deleteFromCloudinary(
          existingAchievement.certificatePublicId,
          resourceType,
        );

        console.log("Cloudinary certificate deletion:", deleteResult);

        if (deleteResult.result !== "ok") {
          console.error("Certificate cleanup:", deleteResult);
        }
      } catch (error) {
        console.error("Failed to delete certificate:", error);
      }
    }

    return sendSuccess(res, "Achievement deleted successfully");
  } catch (error) {
    console.error("Delete achievement error:", error);
    return sendError(res, "Failed to delete achievement");
  }
});

// Get public website settings
app.get("/api/settings", async (req, res) => {
  try {
    const settings = await db.collection("site-settings").findOne(
      { settingsKey: "main" },
      {
        projection: {
          _id: 0,
          settingsKey: 0,
          updatedAt: 0,
        },
      },
    );

    if (!settings) {
      return sendSuccess(res, "Website settings fetched successfully", null);
    }

    return sendSuccess(res, "Website settings fetched successfully", settings);
  } catch (error) {
    console.error("Get website settings error:", error);
    return sendError(res, "Failed to fetch website settings");
  }
});

// Get admin website settings
app.get("/api/admin/settings", verifyAdmin, async (req, res) => {
  try {
    const settings = await db.collection("site-settings").findOne({
      settingsKey: "main",
    });

    return sendSuccess(
      res,
      "Admin website settings fetched successfully",
      settings,
    );
  } catch (error) {
    console.error("Get admin website settings error:", error);
    return sendError(res, "Failed to fetch admin website settings");
  }
});

// Update website settings
app.put("/api/admin/settings", verifyAdmin, async (req, res) => {
  try {
    const validation = siteSettingsSchema.safeParse(req.body);

    if (!validation.success) {
      return sendError(res, validation.error.issues[0].message, 400);
    }

    const settingsData = {
      ...validation.data,
      settingsKey: "main",
      updatedAt: new Date(),
    };

    const result = await db.collection("site-settings").findOneAndUpdate(
      { settingsKey: "main" },
      {
        $set: settingsData,
        $setOnInsert: {
          createdAt: new Date(),
        },
      },
      {
        upsert: true,
        returnDocument: "after",
      },
    );

    return sendSuccess(res, "Website settings updated successfully", result);
  } catch (error) {
    console.error("Update website settings error:", error);
    return sendError(res, "Failed to update website settings");
  }
});

// Get all projects
app.get("/api/projects", async (req, res, next) => {
  try {
    const projects = await db
      .collection("projects")
      .find({ status: "published" })
      .sort({ createdAt: -1 })
      .toArray();

    return sendSuccess(res, "Projects retrieved successfully!", projects);
  } catch (error) {
    next(error);
  }
});

// Get portfolio analytics (Admin only)

app.get("/api/admin/analytics", verifyAdmin, async (req, res, next) => {
  try {
    const analyticsCollection = db.collection("analytics-events");

    const [
      totalWebsiteVisits,
      totalProjectViews,
      totalResumeDownloads,
      totalContactSubmissions,
      mostViewedProjects,
    ] = await Promise.all([
      // Total website visits
      analyticsCollection.countDocuments({
        eventType: "visit",
      }),

      // Total project views
      analyticsCollection.countDocuments({
        eventType: "project_view",
      }),

      // Total resume downloads
      analyticsCollection.countDocuments({
        eventType: "resume_download",
      }),

      // Total contact form submissions
      db.collection("contact-messages").countDocuments(),

      // Most viewed published projects
      analyticsCollection
        .aggregate([
          {
            $match: {
              eventType: "project_view",
              projectId: { $exists: true },
            },
          },
          {
            $group: {
              _id: "$projectId",
              totalViews: { $sum: 1 },
            },
          },
          {
            $lookup: {
              from: "projects",
              let: { projectId: "$_id" },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $and: [
                        { $eq: ["$_id", "$$projectId"] },
                        { $eq: ["$status", "published"] },
                      ],
                    },
                  },
                },
                {
                  $project: {
                    title: 1,
                    slug: 1,
                  },
                },
              ],
              as: "project",
            },
          },
          {
            $unwind: "$project",
          },
          {
            $sort: {
              totalViews: -1,
            },
          },
          {
            $limit: 5,
          },
          {
            $project: {
              _id: 1,
              title: "$project.title",
              slug: "$project.slug",
              totalViews: 1,
            },
          },
        ])
        .toArray(),
    ]);

    return sendSuccess(res, "Analytics retrieved successfully.", {
      totalWebsiteVisits,
      totalProjectViews,
      totalResumeDownloads,
      totalContactSubmissions,
      mostViewedProjects,
    });
  } catch (error) {
    console.error("Get analytics error:", error);
    next(error);
  }
});

// Get contact messages for admin with read/unread filter
app.get("/api/admin/messages", verifyAdmin, async (req, res, next) => {
  try {
    const { isRead } = req.query;

    const filter = {};

    const { search } = req.query;

    const { sort } = req.query;

    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 10;

    // Validate pagination values
    if (
      !Number.isInteger(page) ||
      !Number.isInteger(limit) ||
      page < 1 ||
      limit < 1 ||
      limit > 50
    ) {
      return sendError(res, "Invalid pagination values.", 400);
    }

    const skip = (page - 1) * limit;

    // Validate sorting option
    if (sort !== undefined && sort !== "newest" && sort !== "oldest") {
      return sendError(res, "sort must be newest or oldest.", 400);
    }

    const sortOrder = sort === "oldest" ? 1 : -1;

    // Search by name, email, subject, or message
    if (search !== undefined) {
      if (typeof search !== "string" || search.trim().length > 100) {
        return sendError(res, "Invalid search query.", 400);
      }

      const searchTerm = search.trim();

      if (searchTerm) {
        const escapedSearch = searchTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

        filter.$or = [
          { fullName: { $regex: escapedSearch, $options: "i" } },
          { email: { $regex: escapedSearch, $options: "i" } },
          { subject: { $regex: escapedSearch, $options: "i" } },
          { message: { $regex: escapedSearch, $options: "i" } },
        ];
      }
    }

    // Validate and apply read/unread filter
    if (isRead !== undefined) {
      if (isRead !== "true" && isRead !== "false") {
        return sendError(res, "isRead must be true or false.", 400);
      }

      filter.isRead = isRead === "true";
    }

    const collection = db.collection("contact-messages");

    // Get messages and total count simultaneously
    const [messages, totalMessages] = await Promise.all([
      collection
        .find(filter)
        .sort({ createdAt: sortOrder })
        .skip(skip)
        .limit(limit)
        .toArray(),

      collection.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(totalMessages / limit);

    return sendSuccess(res, "Contact messages retrieved successfully!", {
      messages,
      pagination: {
        currentPage: page,
        limit,
        totalMessages,
        totalPages,
        hasNextPage: page < totalPages,
        hasPreviousPage: page > 1,
      },
    });
  } catch (error) {
    next(error);
  }
});

// Mark contact message as read or unread
app.patch(
  "/api/admin/messages/:id/read",
  verifyAdmin,
  async (req, res, next) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return sendError(res, "Invalid message ID.", 400);
      }

      const { isRead } = req.body;

      if (typeof isRead !== "boolean") {
        return sendError(res, "isRead must be a boolean value.", 400);
      }

      const result = await db.collection("contact-messages").updateOne(
        { _id: new ObjectId(id) },
        {
          $set: {
            isRead,
            updatedAt: new Date(),
          },
        },
      );

      if (result.matchedCount === 0) {
        return sendError(res, "Contact message not found.", 404);
      }

      const updatedMessage = await db
        .collection("contact-messages")
        .findOne({ _id: new ObjectId(id) });

      return sendSuccess(
        res,
        `Message marked as ${isRead ? "read" : "unread"}.`,
        updatedMessage,
      );
    } catch (error) {
      next(error);
    }
  },
);

// Delete a contact message
app.delete("/api/admin/messages/:id", verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return sendError(res, "Invalid message ID.", 400);
    }

    const result = await db.collection("contact-messages").deleteOne({
      _id: new ObjectId(id),
    });

    if (result.deletedCount === 0) {
      return sendError(res, "Contact message not found.", 404);
    }

    return sendSuccess(res, "Contact message deleted successfully!");
  } catch (error) {
    next(error);
  }
});

// Get all projects for admin
app.get("/api/admin/projects", verifyAdmin, async (req, res, next) => {
  try {
    const projects = await db
      .collection("projects")
      .find({})
      .sort({ createdAt: -1 })
      .toArray();

    return sendSuccess(res, "All projects retrieved successfully!", projects);
  } catch (error) {
    next(error);
  }
});

// Get a single project by ID for admin
app.get("/api/admin/projects/:id", verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return sendError(res, "Invalid project ID.", 400);
    }

    const project = await db.collection("projects").findOne({
      _id: new ObjectId(id),
    });

    if (!project) {
      return sendError(res, "Project not found.", 404);
    }

    return sendSuccess(res, "Project retrieved successfully!", project);
  } catch (error) {
    next(error);
  }
});

// Update a project

app.put("/api/admin/projects/:id", verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return sendError(res, "Invalid project ID.", 400);
    }

    const projectsCollection = db.collection("projects");

    // Get the existing project before updating.
    const existingProject = await projectsCollection.findOne({
      _id: new ObjectId(id),
    });

    if (!existingProject) {
      return sendError(res, "Project not found.", 404);
    }

    // Preserve existing Public IDs when they are omitted from the request.
    const requestData = { ...req.body };

    if (
      !Object.prototype.hasOwnProperty.call(requestData, "coverImagePublicId")
    ) {
      requestData.coverImagePublicId = existingProject.coverImagePublicId || "";
    }

    if (
      !Object.prototype.hasOwnProperty.call(requestData, "screenshotsPublicIds")
    ) {
      requestData.screenshotsPublicIds =
        existingProject.screenshotsPublicIds || [];
    }

    const validation = projectSchema.safeParse(requestData);

    if (!validation.success) {
      return sendError(res, "Invalid project data.", 400);
    }

    const updatedData = {
      ...validation.data,
      updatedAt: new Date(),
    };

    // Update MongoDB first.
    await projectsCollection.updateOne(
      { _id: new ObjectId(id) },
      { $set: updatedData },
    );

    // Collect the Public IDs still used by the updated project.
    const retainedPublicIds = new Set(
      [
        updatedData.coverImagePublicId,
        ...updatedData.screenshotsPublicIds,
      ].filter(Boolean),
    );

    // Collect the old image IDs.
    const oldPublicIds = [
      existingProject.coverImagePublicId,
      ...(existingProject.screenshotsPublicIds || []),
    ].filter(Boolean);

    // Delete only old images that are no longer used.
    const publicIdsToDelete = [...new Set(oldPublicIds)].filter((publicId) => {
      const isCoverImage = publicId.startsWith(
        "jubail-portfolio/projects/covers/",
      );

      const isScreenshot = publicId.startsWith(
        "jubail-portfolio/projects/screenshots/",
      );

      return (isCoverImage || isScreenshot) && !retainedPublicIds.has(publicId);
    });

    const cleanupResults = await Promise.allSettled(
      publicIdsToDelete.map((publicId) =>
        deleteFromCloudinary(publicId, "image"),
      ),
    );

    cleanupResults.forEach((result, index) => {
      if (result.status === "rejected") {
        console.error(
          "Project image cleanup failed:",
          publicIdsToDelete[index],
          result.reason,
        );
      }
    });

    const updatedProject = await projectsCollection.findOne({
      _id: new ObjectId(id),
    });

    return sendSuccess(res, "Project updated successfully.", updatedProject);
  } catch (error) {
    next(error);
  }
});

// Delete a project

app.delete("/api/admin/projects/:id", verifyAdmin, async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return sendError(res, "Invalid project ID.", 400);
    }

    const projectsCollection = db.collection("projects");

    // Find the project before deleting it.
    const existingProject = await projectsCollection.findOne({
      _id: new ObjectId(id),
    });

    if (!existingProject) {
      return sendError(res, "Project not found.", 404);
    }

    // Delete the project from MongoDB first.
    const deleteResult = await projectsCollection.deleteOne({
      _id: new ObjectId(id),
    });

    if (deleteResult.deletedCount === 0) {
      return sendError(res, "Project could not be deleted.", 500);
    }

    // Collect all associated Cloudinary Public IDs.
    const publicIds = [
      existingProject.coverImagePublicId,
      ...(existingProject.screenshotsPublicIds || []),
    ].filter(Boolean);

    // Keep only IDs belonging to the project's Cloudinary folders.
    const validPublicIds = [...new Set(publicIds)].filter(
      (publicId) =>
        publicId.startsWith("jubail-portfolio/projects/covers/") ||
        publicId.startsWith("jubail-portfolio/projects/screenshots/"),
    );

    // Delete associated images from Cloudinary.
    const cleanupResults = await Promise.allSettled(
      validPublicIds.map((publicId) => deleteFromCloudinary(publicId, "image")),
    );

    cleanupResults.forEach((result, index) => {
      if (result.status === "rejected") {
        console.error(
          "Project image cleanup failed:",
          validPublicIds[index],
          result.reason,
        );
      }
    });

    return sendSuccess(
      res,
      "Project and associated images deleted successfully.",
      { deletedProjectId: id },
    );
  } catch (error) {
    next(error);
  }
});

// Upload profile photo (Admin only)
app.post(
  "/api/admin/upload/profile",
  verifyAdmin,
  upload.single("image"),
  validateUploadedFile,
  async (req, res, next) => {
    try {
      if (!req.file.detectedMimeType.startsWith("image/")) {
        return sendError(res, "Please upload a valid image file.", 400);
      }

      const result = await uploadToCloudinary(req.file.buffer, {
        folder: "jubail-portfolio/profile",
        resource_type: "image",
        transformation: [
          {
            width: 800,
            height: 800,
            crop: "limit",
            quality: "auto",
            fetch_format: "auto",
          },
        ],
      });

      return sendSuccess(
        res,
        "Profile photo uploaded successfully.",
        {
          url: result.secure_url,
          publicId: result.public_id,
          format: result.format,
          width: result.width,
          height: result.height,
          bytes: result.bytes,
        },
        201,
      );
    } catch (error) {
      next(error);
    }
  },
);

// Update portfolio profile (Admin only)

app.put("/api/admin/profile", verifyAdmin, async (req, res) => {
  try {
    const result = profileSchema.safeParse(req.body);

    if (!result.success) {
      return sendError(res, "Invalid profile data.", 400);
    }

    // Get the existing profile from MongoDB
    const existingProfile = await db.collection("profiles").findOne({
      profileKey: "main",
    });

    // Keep the previous profile photo public ID if not provided
    const newProfilePhotoPublicId =
      req.body.profilePhotoPublicId ??
      existingProfile?.profilePhotoPublicId ??
      "";

    // Keep the previous resume public ID if not provided
    const newResumePDFPublicId = result.data.resumePDF
      ? (req.body.resumePDFPublicId ?? existingProfile?.resumePDFPublicId ?? "")
      : "";

    // Validate profile photo public ID
    if (
      newProfilePhotoPublicId &&
      !newProfilePhotoPublicId.startsWith("jubail-portfolio/profile/")
    ) {
      return sendError(res, "Invalid profile photo reference.", 400);
    }

    // Validate resume public ID
    if (
      newResumePDFPublicId &&
      !newResumePDFPublicId.startsWith("jubail-portfolio/resume/")
    ) {
      return sendError(res, "Invalid resume reference.", 400);
    }

    const now = new Date();

    // Update the profile in MongoDB
    await db.collection("profiles").updateOne(
      { profileKey: "main" },
      {
        $set: {
          ...result.data,
          profilePhotoPublicId: newProfilePhotoPublicId,
          resumePDFPublicId: newResumePDFPublicId,
          resumePDFResourceType: "raw",
          updatedAt: now,
        },
        $setOnInsert: {
          profileKey: "main",
          createdAt: now,
        },
      },
      { upsert: true },
    );

    // Delete the previous profile photo after a successful update
    if (
      existingProfile?.profilePhotoPublicId &&
      existingProfile.profilePhotoPublicId !== newProfilePhotoPublicId &&
      existingProfile.profilePhotoPublicId.startsWith(
        "jubail-portfolio/profile/",
      )
    ) {
      try {
        const deleteResult = await deleteFromCloudinary(
          existingProfile.profilePhotoPublicId,
        );

        console.log("Cloudinary profile photo deletion:", deleteResult);

        if (deleteResult.result !== "ok") {
          console.error("Old profile photo cleanup:", deleteResult);
        }
      } catch (error) {
        console.error("Failed to delete old profile photo:", error);
      }
    }

    // Delete the previous resume after a successful update
    if (
      existingProfile?.resumePDFPublicId &&
      existingProfile.resumePDFPublicId !== newResumePDFPublicId &&
      existingProfile.resumePDFPublicId.startsWith("jubail-portfolio/resume/")
    ) {
      try {
        const deleteResult = await deleteFromCloudinary(
          existingProfile.resumePDFPublicId,
          "raw",
        );

        console.log("Cloudinary resume deletion:", deleteResult);

        if (deleteResult.result !== "ok") {
          console.error("Old resume cleanup:", deleteResult);
        }
      } catch (error) {
        console.error("Failed to delete old resume:", error);
      }
    }

    // Get the updated profile
    const profile = await db.collection("profiles").findOne(
      { profileKey: "main" },
      {
        projection: {
          _id: 0,
          profileKey: 0,
        },
      },
    );

    return sendSuccess(res, "Profile updated successfully.", profile);
  } catch (error) {
    console.error("Update profile error:", error);
    return sendError(res, "Failed to update profile.");
  }
});

// Upload project cover image (Admin only)
app.post(
  "/api/admin/upload/project-cover",
  verifyAdmin,
  upload.single("image"),
  validateUploadedFile,
  async (req, res, next) => {
    try {
      if (!req.file.detectedMimeType.startsWith("image/")) {
        return sendError(res, "Please upload a valid image file.", 400);
      }

      const result = await uploadToCloudinary(req.file.buffer, {
        folder: "jubail-portfolio/projects/covers",
        resource_type: "image",
        transformation: [
          {
            width: 1600,
            height: 1000,
            crop: "limit",
            quality: "auto",
            fetch_format: "auto",
          },
        ],
      });

      return sendSuccess(
        res,
        "Project cover image uploaded successfully.",
        {
          url: result.secure_url,
          publicId: result.public_id,
          format: result.format,
          width: result.width,
          height: result.height,
          bytes: result.bytes,
        },
        201,
      );
    } catch (error) {
      next(error);
    }
  },
);

// Upload multiple project screenshots (Admin only)
app.post(
  "/api/admin/upload/project-screenshots",
  verifyAdmin,
  upload.array("images", 10),
  validateUploadedFiles,
  async (req, res, next) => {
    try {
      const uploadResults = await Promise.all(
        req.files.map((file) =>
          uploadToCloudinary(file.buffer, {
            folder: "jubail-portfolio/projects/screenshots",
            resource_type: "image",
            transformation: [
              {
                width: 1600,
                height: 1200,
                crop: "limit",
                quality: "auto",
                fetch_format: "auto",
              },
            ],
          }),
        ),
      );

      const uploadedFiles = uploadResults.map((result) => ({
        url: result.secure_url,
        publicId: result.public_id,
        format: result.format,
        width: result.width,
        height: result.height,
        bytes: result.bytes,
      }));

      return sendSuccess(
        res,
        "Project screenshots uploaded successfully.",
        {
          totalUploaded: uploadedFiles.length,
          files: uploadedFiles,
        },
        201,
      );
    } catch (error) {
      next(error);
    }
  },
);

// Upload resume PDF (Admin only)
app.post(
  "/api/admin/upload/resume",
  verifyAdmin,
  upload.single("file"),
  validateUploadedFile,
  async (req, res, next) => {
    try {
      if (req.file.detectedMimeType !== "application/pdf") {
        return sendError(res, "Please upload a valid PDF file.", 400);
      }

      const result = await uploadToCloudinary(req.file.buffer, {
        folder: "jubail-portfolio/resume",
        resource_type: "raw",
      });

      return sendSuccess(
        res,
        "Resume uploaded successfully.",
        {
          url: result.secure_url,
          publicId: result.public_id,
          format: result.format,
          bytes: result.bytes,
          resourceType: result.resource_type,
        },
        201,
      );
    } catch (error) {
      next(error);
    }
  },
);

app.post(
  "/api/admin/upload/certificate",
  verifyAdmin,
  upload.single("file"),
  validateUploadedFile,
  async (req, res, next) => {
    try {
      const isPDF = req.file.detectedMimeType === "application/pdf";

      const uploadOptions = isPDF
        ? {
            folder: "jubail-portfolio/achievements/certificates",
            resource_type: "raw",
          }
        : {
            folder: "jubail-portfolio/achievements/certificates",
            resource_type: "image",
            transformation: [
              {
                width: 1600,
                height: 1600,
                crop: "limit",
                quality: "auto",
                fetch_format: "auto",
              },
            ],
          };

      const result = await uploadToCloudinary(req.file.buffer, uploadOptions);

      return sendSuccess(
        res,
        "Certificate uploaded successfully.",
        {
          url: result.secure_url,
          publicId: result.public_id,
          format: result.format,
          bytes: result.bytes,
          resourceType: result.resource_type,
        },
        201,
      );
    } catch (error) {
      next(error);
    }
  },
);

// Create a new project
app.post("/api/projects", verifyAdmin, async (req, res, next) => {
  try {
    const validation = projectSchema.safeParse(req.body);

    if (!validation.success) {
      return sendError(res, "Invalid project data.", 400);
    }

    const projectData = {
      ...validation.data,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await db.collection("projects").insertOne(projectData);

    return sendSuccess(
      res,
      "Project created successfully!",
      { ...projectData, _id: result.insertedId },
      201,
    );
  } catch (error) {
    if (error.code === 11000) {
      return sendError(res, "A project with this slug already exists.", 409);
    }

    next(error);
  }
});

// Get a single project by slug
app.get("/api/projects/:slug", async (req, res, next) => {
  try {
    const project = await db.collection("projects").findOne({
      slug: req.params.slug,
      status: "published",
    });

    if (!project) {
      return sendError(res, "Project not found.", 404);
    }

    return sendSuccess(res, "Project retrieved successfully!", project);
  } catch (error) {
    next(error);
  }
});

// Update featured project status and order
app.patch(
  "/api/admin/projects/:id/featured",
  verifyAdmin,
  async (req, res, next) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return sendError(res, "Invalid project ID.", 400);
      }

      const validation = featuredProjectSchema.safeParse(req.body);

      if (!validation.success) {
        return sendError(res, "Invalid featured project data.", 400);
      }

      const { isFeatured, featuredOrder } = validation.data;

      const project = await db.collection("projects").findOne({
        _id: new ObjectId(id),
      });

      if (!project) {
        return sendError(res, "Project not found.", 404);
      }

      if (isFeatured && project.status !== "published") {
        return sendError(res, "Only published projects can be featured.", 400);
      }

      const result = await db.collection("projects").updateOne(
        { _id: new ObjectId(id) },
        {
          $set: {
            isFeatured,
            featuredOrder,
            updatedAt: new Date(),
          },
        },
      );

      const updatedProject = await db.collection("projects").findOne({
        _id: new ObjectId(id),
      });

      return sendSuccess(
        res,
        "Featured project updated successfully!",
        updatedProject,
      );
    } catch (error) {
      if (error.code === 11000) {
        return sendError(res, "This featured order is already occupied.", 409);
      }

      next(error);
    }
  },
);

// Get featured projects
app.get("/api/featured-projects", async (req, res, next) => {
  try {
    const projects = await db
      .collection("projects")
      .find({
        status: "published",
        isFeatured: true,
      })
      .sort({ featuredOrder: 1 })
      .limit(3)
      .toArray();

    return sendSuccess(
      res,
      "Featured projects retrieved successfully!",
      projects,
    );
  } catch (error) {
    next(error);
  }
});

// API health check
app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Jubail Portfolio API is running!",
  });
});

// Handle unknown API routes
app.use("/api", (req, res) => {
  res.status(404).json({
    success: false,
    message: "API route not found.",
  });
});

// Handle file upload errors
app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      return sendError(res, "File size cannot exceed 10 MB.", 400);
    }

    return sendError(res, error.message, 400);
  }

  if (error.message?.includes("Only JPG, PNG, WEBP and PDF")) {
    return sendError(res, error.message, 400);
  }

  next(error);
});

// Handle application errors
app.use((error, req, res, next) => {
  console.error("Server error:", error);

  res.status(error.status || 500).json({
    success: false,
    message: error.status ? error.message : "Internal server error.",
  });
});

// Start server after database connection
const startServer = async () => {
  try {
    await connectDB();

    app.listen(PORT, () => {
      console.log(`Server is running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Server startup failed:", error.message);
    process.exit(1);
  }
};

startServer();
