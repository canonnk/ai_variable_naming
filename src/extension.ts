// The module 'vscode' contains the VS Code extensibility API
// Import the module and reference it with the alias vscode in your code below
import * as vscode from 'vscode';
import * as path from 'path';
import OpenAI from "openai";

const LAST_SELECTED_OPTION_KEY = 'aivariablenaming.lastSelectedOption';

/**
 * 定义不同语言的注释符号。
 */
const LANGUAGE_COMMENT_CONFIG: { [key: string]: { line?: string; blockStart?: string; blockEnd?: string; } } = {
    '.js': { line: '//', blockStart: '/*', blockEnd: '*/' },
    '.ts': { line: '//', blockStart: '/*', blockEnd: '*/' },
    '.jsx': { line: '//', blockStart: '/*', blockEnd: '*/' },
    '.tsx': { line: '//', blockStart: '/*', blockEnd: '*/' },
    '.css': { blockStart: '/*', blockEnd: '*/' },
    '.scss': { line: '//', blockStart: '/*', blockEnd: '*/' },
    '.cs': { line: '//', blockStart: '/*', blockEnd: '*/' },
    '.java': { line: '//', blockStart: '/*', blockEnd: '*/' },
    '.c': { line: '//', blockStart: '/*', blockEnd: '*/' },
    '.cpp': { line: '//', blockStart: '/*', blockEnd: '*/' },
    '.go': { line: '//', blockStart: '/*', blockEnd: '*/' },
    '.php': { line: '//', blockStart: '/*', blockEnd: '*/' },
    '.py': { line: '#' }, // Python 主要使用 #，块注释是 """..."""，我们暂时简化为只处理行注释
    '.rb': { line: '#' },
    '.sh': { line: '#' },
    '.sql': { line: '--', blockStart: '/*', blockEnd: '*/' },
    '.html': { blockStart: '<!--', blockEnd: '-->' },
    '.xml': { blockStart: '<!--', blockEnd: '-->' },
};


export function activate(context: vscode.ExtensionContext) {
	/**
	 * 自动命名变量命令
	 */
	const disposable = vscode.commands.registerCommand('aivariablenaming.autoNameVariable', async () => {
		const openai = getOpenAiInstance();
		//#region 获取文件扩展名

		// 获取当前文件扩展名
		const editor = vscode.window.activeTextEditor;
		if (!editor) {
			vscode.window.showWarningMessage('No active text editor found.');
			return; // 没有活动的编辑器，无法继续
		}
		// 程序扩展名
		const fileExtension = path.extname(editor.document.uri.fsPath);

		//#endregion

		//#region 获取要命名的文本

		// 获取当前选中的文本，如果没有选中则弹出输出框输入文本
		let selectedText = '';
		const selection = editor.selection;

		// 如果有选中的文本
		if (!selection.isEmpty) {
			selectedText = editor.document.getText(selection);
		}
		// 如果没有选中的文本，弹出输入框
		else {
			const input = await vscode.window.showInputBox({
				prompt: '请输入需要命名的中文：',
				placeHolder: '在此输入文本',
			});
			if (input !== undefined) {
				selectedText = input;
			} else {
				return; // 用户取消输入，退出
			}
		}

		//#endregion

		//#region 调用 OpenAI API 获取变量命名建议，并记录上次用户的选择

		// 调用 OpenAI API 获取变量命名建议
		let resJson = await vscode.window.withProgress({
			location: vscode.ProgressLocation.Notification, // 在右下角显示通知
			title: getLoadingString(), // 通知的主标题
			cancellable: true // 显示一个 "取消" 按钮
		}, async (progress, token) => {
			const completion = await openai.chat.completions.create({
				messages: [
					{ role: "system", content: "现在你是一个变量命名程序，我会给你一个中文名称，你需要推断程序的语言并起一个合适的变量名，并且按以下json返回：按以下方式输出：[\"camelCase\",\"snake_case\",\"PascalCase\",\"kebab-case\", \"SCREAMING_SNAKE_CASE\"]" },
					{ role: "user", content: selectedText }
				],
				model: "deepseek-chat",
			});

			// 正常返回 API 结果
			return completion.choices[0].message.content ?? "[]";
		});

		const res = JSON.parse(resJson);

		let opations = [
			{ label: res[0], description: `camelCase` },
			{ label: res[1], description: `snake_case` },
			{ label: res[2], description: `PascalCase` },
			{ label: res[3], description: `kebab-case` },
			{ label: res[4], description: `SCREAMING_SNAKE_CASE` },
		];

		// 定义原始的选项列表
		const baseOptions: vscode.QuickPickItem[] = opations;

		// 从 globalState 读取上次的选择
		const lastSelectedLabel = context.globalState.get<string>(LAST_SELECTED_OPTION_KEY);

		// 动态重排选项数组
		let displayOptions = [...baseOptions];
		if (lastSelectedLabel) {
			const lastSelectedItem = displayOptions.find(option => option.description === lastSelectedLabel);
			if (lastSelectedItem) {
				const otherOptions = displayOptions.filter(option => option.description !== lastSelectedLabel);
				displayOptions = [lastSelectedItem, ...otherOptions];
			}
		}

		// 显示重排后的 Quick Pick
		const selectedOption = await vscode.window.showQuickPick(displayOptions, {
			placeHolder: '选中你想要复制的格式',
		});

		if (!selectedOption) {
			return;
		}

		// 用户做出选择后，将新的选择存储到 globalState
		await context.globalState.update(LAST_SELECTED_OPTION_KEY, selectedOption.description);

		//#endregion

		// 将文本写入剪贴板
		await vscode.env.clipboard.writeText(selectedOption.label);

		// 给用户成功的提示
		vscode.window.showInformationMessage(`复制成功: "${selectedOption.label}"`);
	});

	context.subscriptions.push(disposable);

	/**
	 * 自动生成函数命令
	 */
	const aotuGenerateFunction = vscode.commands.registerCommand('aivariablenaming.autoGenerateFunction', async () => {
		const openai = getOpenAiInstance();

		// 获取当前文件扩展名
		const editor = vscode.window.activeTextEditor;
		if (!editor) {
			vscode.window.showWarningMessage('No active text editor found.');
			return; // 没有活动的编辑器，无法继续
		}
		// 程序扩展名
		const fileExtension = path.extname(editor.document.uri.fsPath);

		// 获取光标上方的注释内容
		const comments = getPreviousLineComments(editor, fileExtension);
		if (!comments) {
			vscode.window.showWarningMessage('未找到上方的注释内容。');
			return;
		}

		// 调用 OpenAI API 获取函数生成建议
		let functionCode = await vscode.window.withProgress({
			location: vscode.ProgressLocation.Notification,
			title: getLoadingString(),
			cancellable: true
		}, async (progress, token) => {
			const completion = await openai.chat.completions.create({
				messages: [
					{ role: "system", content: "现在你是一个代码生成程序，我会给你一些注释内容和文件类型，你需要根据文件后缀名判断编程语言和注释内容生成函数名，然后输出空函数实现的源代码，不要包含markdown格式" },
					{ role: "user", content: `注释：${comments}\n后缀名：${fileExtension}` }
				],
				model: "deepseek-chat",
			});
			
			vscode.window.showWarningMessage(completion.choices[0].message.content ?? "");
			
			return completion.choices[0].message.content ?? "";
		});

		// 清理代码，去除可能的 markdown 代码块标记
		// g - 全局匹配 (替换所有匹配项, 而非仅第一个)
		// m - 多行模式 (让 ^ 匹配每一行的开头)
		functionCode = functionCode.replace(/^\s*```.*\n?/gm, '')

		// 将生成的函数代码插入到光标位置
		editor.edit(editBuilder => {
			const position = editor.selection.active;
			editBuilder.insert(position, functionCode);
		});

		vscode.window.showInformationMessage('函数生成成功！');
	});

	context.subscriptions.push(aotuGenerateFunction);
}

/**
 * 获取一个随机的加载提示字符串。
 * @returns 
 */
function getLoadingString(): string {
	const loadingStrings = [
		"正在思考变量命名...",
		"变量命名中，请稍候...",
		"智能命名变量中...",
		"正在为您生成变量名...",
		"变量命名助手正在工作...",
		"正在和服务器吵架, 快好了...",
		"AI正在摸鱼, 已发消息催促...",
		"正在泡咖啡提神, 马上回来...",
		"后台小哥正在重启服务...",
		"正在进行量子纠缠, 勿扰...",
		"正在召唤后端工程师, 请保持耐心...",
		"正在给CPU降温, 有点烫...",
		"正在寻找丢失的分号...",
		"正在和产品经理对线, 马上就赢了...",
		"正在请求喵星人支援...",
		"正在升级祖传代码...",
		"正在让代码跑一会儿, 它累了...",
		"正在占卜今天的黄道吉日...",
	];
	const randomIndex = Math.floor(Math.random() * loadingStrings.length);
	return loadingStrings[randomIndex];
}


/**
 * 智能地从光标位置向上查找并返回连续的注释行内容（支持单行和块注释）。
 * @param editor 当前的 VS Code 文本编辑器实例。
 * @param fileExtension 当前文件的扩展名。
 * @returns 合并后的注释字符串。
 */
function getPreviousLineComments(editor: vscode.TextEditor, fileExtension: string): string {
    const config = LANGUAGE_COMMENT_CONFIG[fileExtension.toLowerCase()];
    if (!config) { return ''; }

    const { line: lineComment, blockStart, blockEnd } = config;
    const collectedComments: string[] = [];
    let currentLineNumber = editor.selection.active.line - 1;

    while (currentLineNumber >= 0) {
        const line = editor.document.lineAt(currentLineNumber);
        const trimmedLine = line.text.trim();

        if (trimmedLine === '') {
            currentLineNumber--;
            continue;
        }

        let isComment = false;

        // 优先处理块注释
        if (blockStart && blockEnd && trimmedLine.endsWith(blockEnd)) {
            const blockLines: string[] = [];
            let blockSearchLine = currentLineNumber;
            let blockFound = false;

            // 从块注释结尾开始，向上查找开头
            while (blockSearchLine >= 0) {
                const searchLine = editor.document.lineAt(blockSearchLine).text;
                blockLines.unshift(searchLine); // 保持原始顺序
                if (searchLine.trim().startsWith(blockStart)) {
                    blockFound = true;
                    break;
                }
                blockSearchLine--;
            }

            if (blockFound) {
                let blockContent = blockLines.join('\n');
                // 清理整个块的注释标记
                blockContent = blockContent
                    .replace(new RegExp(`^\\s*${escapeRegex(blockStart)}`), '')
                    .replace(new RegExp(`${escapeRegex(blockEnd)}\\s*$`), '')
                    .split('\n')
                    .map(l => l.replace(/^\s*\*\s?/, '')) // 清理每行开头的 *
                    .join(' ')
                    .trim();
                
                collectedComments.unshift(blockContent);
                currentLineNumber = blockSearchLine - 1; // 跳过已处理的块
                isComment = true;
            }
        } 
        
        // 如果不是块注释，再检查是否是单行注释
        if (!isComment && lineComment && trimmedLine.startsWith(lineComment)) {
            const commentContent = trimmedLine.substring(lineComment.length).trim();
            collectedComments.unshift(commentContent);
            currentLineNumber--;
            isComment = true;
        }

        // 如果当前行既不是块注释也不是单行注释，则停止查找
        if (!isComment) {
            break;
        }
    }

    return collectedComments.join(' ');
}

/**
 * 辅助函数，用于转义正则表达式中的特殊字符。
 */
function escapeRegex(string: string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

let  OPENAI_INSTANCE: OpenAI;
function getOpenAiInstance() {
	if (OPENAI_INSTANCE) {
		return OPENAI_INSTANCE;
	}
	const EXT_CONFIGS = vscode.workspace.getConfiguration('aivariablenaming');

	const OPENAI_API_KEY = EXT_CONFIGS.get<string>('openaiApiKey');
	const OPENAI_API_URL = EXT_CONFIGS.get<string>('openaiUrl');

	if (!OPENAI_API_KEY || !OPENAI_API_URL) {
		vscode.window.showErrorMessage('OPENAI API Key 或 URL 未配置，请前往设置页面进行配置。可以使用 DeepSeek 提供的免费 API Key 和 URL。');
		throw new Error('OpenAI API Key or URL is not configured.');
	}

	const openai = new OpenAI({
		baseURL: OPENAI_API_URL,
		apiKey: OPENAI_API_KEY
	});
	
	// 保存openai实力，避免重复创建
	OPENAI_INSTANCE = openai;

	return openai;
}

// This method is called when your extension is deactivated
export function deactivate() { }
