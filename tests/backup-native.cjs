// Compile against SDK 23, then run the real export/checkpoint helpers on the JVM.
// AtomicFile is replaced only at test runtime by a file-backed adapter with fault injection.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'shiti-backup-native-'));
const source = path.join(root, 'android/src/com/shiti/app/MainActivity.java');
const sdk = process.env.ANDROID_JAR || '/usr/lib/android-sdk/platforms/android-23/android.jar';
try {
  const classes = path.join(temp, 'classes'); fs.mkdirSync(classes);
  // A production compile first ensures the adapter does not conceal SDK/API mistakes.
  execFileSync('javac', ['-source','8','-target','8','-Xlint:-options','-classpath',sdk,'-d',classes,source], {stdio:'pipe'});
  const adapter = path.join(temp, 'AtomicFile.java');
  fs.writeFileSync(adapter, String.raw`package android.util;
import java.io.*;
public class AtomicFile {
  public static boolean failWrites, failReads;
  private final File base, backup;
  public AtomicFile(File file) { base=file; backup=new File(file.getPath()+".bak"); }
  public FileOutputStream startWrite() throws IOException {
    if(base.exists()) { if(!backup.exists()) { if(!base.renameTo(backup))throw new IOException(); } else base.delete(); }
    if(failWrites) return new FileOutputStream(base) {
      @Override public void write(byte[] value,int offset,int length)throws IOException {throw new IOException("synthetic storage failure");}
    };
    return new FileOutputStream(base);
  }
  public void finishWrite(FileOutputStream output) {try{output.getFD().sync();output.close();backup.delete();}catch(IOException error){throw new RuntimeException(error);}}
  public void failWrite(FileOutputStream output) {try{output.close();}catch(IOException ignored){}base.delete();backup.renameTo(base);}
  public FileInputStream openRead() throws IOException {if(failReads)throw new IOException("synthetic read failure");if(backup.exists()){base.delete();backup.renameTo(base);}return new FileInputStream(base);}
  public void delete(){base.delete();backup.delete();new File(base.getPath()+".new").delete();}
}`);
  const harness = path.join(temp, 'BackupNativeTest.java');
  fs.writeFileSync(harness, String.raw`package com.shiti.app;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import android.util.AtomicFile;
public final class BackupNativeTest {
  private static int checks;
  private static void check(boolean value,String label){checks++;if(!value)throw new AssertionError(label);}
  private static final class Outcome implements BackupExportOperation.Result {
    int calls; String status, message;
    public void finished(String result,String text){calls++;status=result;message=text;}
  }
  private static String repeat(char value,int count){char[] chars=new char[count];Arrays.fill(chars,value);return new String(chars);}
  public static void main(String[] args)throws Exception {
    final String json="{\"题库\":\"中文😀\\\"\\n\",\"session\":{\"index\":3}}";
    final ByteArrayOutputStream output=new ByteArrayOutputStream();
    BackupExportOperation task=new BackupExportOperation();
    Outcome saved=new Outcome();
    check(task.begin(json),"first export accepted");
    check(!task.begin("{}"),"second concurrent export rejected");
    task.complete(false,new BackupExportOperation.Destination(){public OutputStream open(){return output;}},saved);
    check("saved".equals(saved.status)&&saved.calls==1,"saved callback exactly once");
    check(json.equals(new String(output.toByteArray(),StandardCharsets.UTF_8)),"UTF-8 round trip, quotes and Chinese preserved");
    check(!task.isBusy(),"successful export releases task");
    task.complete(false,null,saved);check(saved.calls==1,"duplicate picker result ignored");
    task.begin(json);Outcome cancelled=new Outcome();
    task.complete(true,new BackupExportOperation.Destination(){public OutputStream open(){throw new AssertionError("cancel must not open a file");}},cancelled);
    check("cancelled".equals(cancelled.status)&&cancelled.calls==1,"cancel callback");
    task.begin(json);Outcome missing=new Outcome();task.complete(false,null,missing);
    check("error".equals(missing.status),"invalid destination callback");
    task.begin(json);Outcome failed=new Outcome();
    task.complete(false,new BackupExportOperation.Destination(){public OutputStream open()throws IOException{throw new IOException("secret-provider-information");}},failed);
    check("error".equals(failed.status)&&!failed.message.contains("secret"),"error callback is generic");
    check(!task.isBusy(),"failed export can retry");
    task.begin(json);Outcome revoked=new Outcome();
    task.complete(false,new BackupExportOperation.Destination(){public OutputStream open(){throw new SecurityException();}},revoked);
    check("error".equals(revoked.status),"revoked permission callback");
    task.begin(json);Outcome nullStream=new Outcome();
    task.complete(false,new BackupExportOperation.Destination(){public OutputStream open(){return null;}},nullStream);
    check("error".equals(nullStream.status),"null provider stream rejected");
    task.begin(json);Outcome writeError=new Outcome();
    task.complete(false,new BackupExportOperation.Destination(){public OutputStream open(){return new OutputStream(){public void write(int value)throws IOException{throw new IOException();}};}},writeError);
    check("error".equals(writeError.status),"write failure callback");
    task.begin(json);task.abandon();Outcome abandoned=new Outcome();task.complete(false,null,abandoned);
    check(!task.isBusy()&&abandoned.calls==0,"destroyed activity releases pending payload");
    check(!LocalJsonFiles.withinLimit(null)&&!LocalJsonFiles.withinLimit(""),"empty payload rejected");
    check(LocalJsonFiles.withinLimit(repeat('a',LocalJsonFiles.MAX_BYTES)),"exact UTF-8 byte limit accepted");
    check(!LocalJsonFiles.withinLimit(repeat('a',LocalJsonFiles.MAX_BYTES+1)),"oversize ASCII rejected");
    check(!LocalJsonFiles.withinLimit(repeat('中',LocalJsonFiles.MAX_BYTES/3+1)),"multi-byte UTF-8 limit enforced");
    check(Arrays.equals(LocalJsonFiles.acceptedMimeTypes(new String[]{"application/json,.json"}),new String[]{"application/json"}),"JSON picker MIME");
    check(LocalJsonFiles.acceptedMimeTypes(new String[]{".docx","application/pdf"}).length==2,"question picker MIME retained");
    check(LocalJsonFiles.acceptedMimeTypes(new String[]{".json",".pdf"}).length==3,"mixed picker MIME");
    check(LocalJsonFiles.safeFileName("../a\\b\n").indexOf('/')<0&&LocalJsonFiles.safeFileName("../a\\b\n").indexOf('\\')<0,"filename cannot carry paths");
    check(LocalJsonFiles.safeFileName(null).equals("shiti-backup.json"),"default filename");
    check(LocalJsonFiles.safeFileName("中文.JSON").equals("中文.JSON"),"existing extension retained");
    check(LocalJsonFiles.checkpointName("../../private").matches("[a-f0-9]{64}\\.json"),"checkpoint names are SHA-256 only");
    check(!LocalJsonFiles.checkpointName("bank1").equals(LocalJsonFiles.checkpointName("bank2")),"bank isolation");
    File directory=new File(args[0],"checkpoints");CheckpointFiles checkpoints=new CheckpointFiles(directory);
    check(checkpoints.write("../../bank",json),"checkpoint write");
    check(json.equals(new CheckpointFiles(directory).read("../../bank")),"fresh instance restores checkpoint without memory state");
    check(directory.list().length==1,"path-like bank ID stays within checkpoint directory");
    check(checkpoints.write("other","{\"index\":9}"),"independent bank write");
    AtomicFile.failWrites=true;
    check(!checkpoints.write("../../bank","{\"index\":100}"),"failed atomic write reported");
    AtomicFile.failWrites=false;
    check(json.equals(checkpoints.read("../../bank")),"failure keeps previous complete checkpoint");
    File target=new File(directory,LocalJsonFiles.checkpointName("../../bank"));
    AtomicFile interrupted=new AtomicFile(target);FileOutputStream partial=interrupted.startWrite();partial.write('{');partial.close();
    check(json.equals(new CheckpointFiles(directory).read("../../bank")),"interrupted write recovers complete checkpoint");
    AtomicFile.failReads=true;
    check(CheckpointFiles.READ_ERROR.equals(checkpoints.read("../../bank")),"existing unreadable checkpoint is not reported as missing");
    AtomicFile.failReads=false;
    check(json.equals(checkpoints.read("../../bank")),"read failure retains complete journal for retry");
    check(checkpoints.read("unknown")==null,"missing checkpoint returns null");
    check(!checkpoints.write("",json)&&CheckpointFiles.READ_ERROR.equals(checkpoints.read(""))&&!checkpoints.remove(""),"invalid ID fails safely");
    check(checkpoints.remove("../../bank")&&checkpoints.read("../../bank")==null,"deletion removes checkpoint and journal");
    check("{\"index\":9}".equals(checkpoints.read("other")),"deletion leaves other bank untouched");
    check(checkpoints.remove("unknown"),"missing checkpoint deletion is idempotent");
    System.out.println("backup-native: SDK 23 compile and "+checks+" JVM cases passed (export callbacks, limits, picker, atomic checkpoint recovery)");
  }
}`);
  execFileSync('javac',['-source','8','-target','8','-Xlint:-options','-classpath',classes+path.delimiter+sdk,'-d',classes,adapter,harness],{stdio:'pipe'});
  process.stdout.write(execFileSync('java',['-Xmx512m','-cp',classes,'com.shiti.app.BackupNativeTest',temp],{encoding:'utf8'}));
  const code=fs.readFileSync(source,'utf8');
  assert.match(code,/JSONObject\.quote\(status\)/);
  assert.match(code,/JSONObject\.quote\(message\)/);
  assert.match(code,/canAccessDocument\(destination, Intent\.FLAG_GRANT_WRITE_URI_PERMISSION\)/);
  assert.match(code,/new Thread\(new Runnable/);
  assert.match(code,/output\.getFD\(\)\.sync\(\)/);
} finally { fs.rmSync(temp,{recursive:true,force:true}); }
