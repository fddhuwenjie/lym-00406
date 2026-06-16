"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.DiskManager = void 0;
const fs = __importStar(require("fs"));
const page_1 = require("./page");
class DiskManager {
    constructor(filename) {
        this.nextPageNumber = 0;
        const exists = fs.existsSync(filename);
        if (exists) {
            const stat = fs.statSync(filename);
            this.nextPageNumber = Math.floor(stat.size / page_1.PAGE_SIZE);
        }
        this.fd = fs.openSync(filename, exists ? "r+" : "w+");
        if (!exists) {
            const metaPage = Buffer.alloc(page_1.PAGE_SIZE);
            metaPage.writeUInt32BE(0, 1);
            fs.writeSync(this.fd, metaPage, 0, page_1.PAGE_SIZE, 0);
            this.nextPageNumber = 1;
        }
    }
    allocatePage() {
        const pageNum = this.nextPageNumber;
        this.nextPageNumber++;
        const empty = Buffer.alloc(page_1.PAGE_SIZE);
        fs.writeSync(this.fd, empty, 0, page_1.PAGE_SIZE, pageNum * page_1.PAGE_SIZE);
        return pageNum;
    }
    readPage(pageNumber) {
        const page = new page_1.Page(pageNumber);
        fs.readSync(this.fd, page.data, 0, page_1.PAGE_SIZE, pageNumber * page_1.PAGE_SIZE);
        return page;
    }
    writePage(page) {
        fs.writeSync(this.fd, page.data, 0, page_1.PAGE_SIZE, page.pageNumber * page_1.PAGE_SIZE);
        page.isDirty = false;
    }
    close() {
        fs.closeSync(this.fd);
    }
    getPageCount() {
        return this.nextPageNumber;
    }
}
exports.DiskManager = DiskManager;
//# sourceMappingURL=disk_manager.js.map